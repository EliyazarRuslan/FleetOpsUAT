// Approval reconciler (spec §15 "Race"; plan Task 2.12). A vendor quotation
// can be left PENDING without an open approval when a request crashed between
// commit and routing, the engine was down, or no initiator was known. Every
// 10 minutes this finds those quotes and routes them again through the
// lifecycle's own routeForApproval (same initiator + cumulative rule).
//
// Safety: rows touched in the last 2 minutes are skipped (a request may still
// be routing them); each quote is re-checked under its `vendor-quote:<id>` app
// lock taken with timeout 0, so a quote someone is changing right now is
// simply skipped until the next tick. Never throws.
import { getPool, getReadPool, sql } from '@/lib/db';
import { getOpenInstanceForObject } from '@/server/workflow/repository';
import { resolveInitiator, routeForApproval } from './lifecycle.core';
import { QuoteLockBusy, readExec, readQuoteState, withQuoteLock } from './lifecycle.sql';
import { hasVendorPortalSchema } from './schema';
import { vendorPortalEnabled } from './session';

export const RECONCILE_BATCH = 50;
export const RECONCILE_MIN_AGE_MINUTES = 2;

export interface ReconcileResult { scanned: number; routed: number; skipped: number; failed: number }

interface Candidate { id: number; vendorId: string; workshopJobId: string; kind: string }

async function findCandidates(): Promise<Candidate[]> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('minAge', sql.Int, RECONCILE_MIN_AGE_MINUTES)
    .query(`
      SELECT TOP ${RECONCILE_BATCH} q.id, q.vendor_id, q.workshop_job_id, q.kind
      FROM quotations q
      WHERE q.status = 'PENDING' AND q.vendor_id IS NOT NULL
        AND q.updated_at < DATEADD(MINUTE, -@minAge, GETDATE())
        AND NOT EXISTS (
          SELECT 1 FROM fc_workflow_instances i
          WHERE i.object_type = 'QUOTATION' AND i.object_id = CAST(q.id AS NVARCHAR(100)) AND i.status = 'pending'
        )
      ORDER BY q.updated_at ASC, q.id ASC
    `);
  return ((r.recordset as Record<string, unknown>[] | undefined) ?? []).map((row) => ({
    id: Number(row.id),
    vendorId: String(row.vendor_id),
    workshopJobId: String(row.workshop_job_id ?? ''),
    kind: String(row.kind ?? '').toUpperCase(),
  }));
}

type Outcome = 'routed' | 'skipped';

/** Quotations already reported as unroutable (no initiator) by this process. */
const noInitiatorLogged = new Set<number>();
const NO_INITIATOR_LOG_CAP = 10_000;

/** Test hook: forget which quotations were already reported. */
export function resetReconcileWarnings(): void {
  noInitiatorLogged.clear();
}

/** No initiator at all (not even VENDOR_PORTAL_SYSTEM_USER_ID): report once per quotation per process. */
function reportNoInitiator(quotationId: number): void {
  if (noInitiatorLogged.has(quotationId)) return;
  if (noInitiatorLogged.size >= NO_INITIATOR_LOG_CAP) noInitiatorLogged.clear();
  noInitiatorLogged.add(quotationId);
  console.error('[vendor-reconcile] no initiator for quotation', quotationId,
    '— set VENDOR_PORTAL_SYSTEM_USER_ID; it stays PENDING without an approval');
}

/** Under the quote's app lock: still PENDING, still no open approval → route it. */
async function reconcileOne(c: Candidate): Promise<Outcome> {
  const jobId = c.kind === 'SUPPLEMENTARY' && c.workshopJobId ? c.workshopJobId : null;
  try {
    return await withQuoteLock(c.id, async (): Promise<Outcome> => {
      const state = await readQuoteState(await readExec(), c.vendorId, c.id);
      if (state?.status !== 'PENDING') return 'skipped';
      if (await getOpenInstanceForObject('QUOTATION', String(c.id))) return 'skipped';
      if (resolveInitiator(state.initiator) == null) {
        reportNoInitiator(c.id);
        return 'skipped';
      }
      await routeForApproval({
        vendorId: c.vendorId, quotationId: c.id, workshopJobId: state.workshopJobId,
        kind: state.kind, subtotal: state.subtotal, initiator: state.initiator,
      });
      return 'routed';
    }, 0, jobId);
  } catch (error) {
    if (error instanceof QuoteLockBusy) return 'skipped';
    throw error;
  }
}

/**
 * Staff legacy approve/reject fallback (a PENDING quotation with no workflow
 * instance): when it is a vendor-portal quote, never decide it inline — route
 * it for approval instead (best effort, same lock + re-checks as a reconciler
 * pass) and return true so the caller answers 409. False for legacy quotes
 * and until the vendor-portal schema exists.
 */
export async function routeStuckVendorQuote(quotationId: number): Promise<boolean> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) return false;
  const r = await pool.request()
    .input('id', sql.Int, quotationId)
    .query('SELECT q.id, q.vendor_id, q.workshop_job_id, q.kind FROM quotations q WHERE q.id = @id');
  const row = (r.recordset as Record<string, unknown>[] | undefined)?.[0];
  if (!row || row.vendor_id == null || String(row.vendor_id).trim() === '') return false;
  try {
    await reconcileOne({
      id: quotationId,
      vendorId: String(row.vendor_id),
      workshopJobId: String(row.workshop_job_id ?? ''),
      kind: String(row.kind ?? '').toUpperCase(),
    });
  } catch (error) {
    console.error('[vendor-portal] routing a stuck vendor quote failed for quotation', quotationId, error);
  }
  return true;
}

/** One reconciler pass. Exposed for tests and the cron runner; never throws. */
export async function reconcileVendorApprovals(): Promise<ReconcileResult> {
  const result: ReconcileResult = { scanned: 0, routed: 0, skipped: 0, failed: 0 };
  // Kill switch: the reconciler no-ops while the portal is switched off.
  if (!vendorPortalEnabled()) return result;
  try {
    if (!(await hasVendorPortalSchema(await getPool()))) return result;
    const candidates = await findCandidates();
    result.scanned = candidates.length;
    // Sequential on purpose: each candidate takes the small lock pool; parallel runs would starve it.
    for (const c of candidates) {
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- bounded batch, lock-pool friendly
        result[await reconcileOne(c)] += 1;
      } catch (error) {
        result.failed += 1;
        console.error('[vendor-reconcile] quotation', c.id, 'failed:', error);
      }
    }
  } catch (error) {
    console.error('[vendor-reconcile] pass failed:', error);
  }
  return result;
}
