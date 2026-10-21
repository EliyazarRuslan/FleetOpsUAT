import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { getQuotationById, canDecideQuotation } from '@/server/workshopQuotations';
import { canDecideQuotationByPolicy } from '../../access';
import { rolesOf } from '@/types/auth';
import * as engine from '@/server/workflow';
import { logActionAudit } from '@/server/audit';
import { afterQuotationDecided } from '@/server/vendorPortal/notify';
import { routeStuckVendorQuote } from '@/server/vendorPortal/reconcile';

const VENDOR_ROUTING_MESSAGE = 'This vendor quote is still being routed for approval — try again in a minute';
const STALE_REVISION_MESSAGE = 'The vendor changed this quote after you opened it — review the latest version before approving';

// Optional: the revision the approver reviewed. When sent, approval is bound to it.
const BodySchema = z.object({ expectedRevision: z.number().int().positive().optional() }).strict();

/** Parse the optional JSON body; an empty body means "no revision binding". */
async function readExpectedRevision(request: NextRequest): Promise<number | undefined | 'invalid'> {
  const text = await request.text();
  if (!text.trim()) return undefined;
  try {
    const parsed = BodySchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.expectedRevision : 'invalid';
  } catch {
    return 'invalid';
  }
}

/** Current revision of the quotation (vendor-portal column). */
async function currentRevision(quotationId: number): Promise<number | null> {
  const pool = await getPool();
  const result = await pool.request().input('id', sql.Int, quotationId)
    .query('SELECT revision FROM quotations WHERE id = @id');
  const row = result.recordset[0] as { revision?: unknown } | undefined;
  return row?.revision == null ? null : Number(row.revision);
}

/** Map a workflow-engine error message to the HTTP status the clients expect. */
function engineErrorStatus(error: string | undefined): number {
  const message = error ?? '';
  if (message.includes('assigned to another approver')) return 403;
  if (message.includes('already') || message.includes('not pending')) return 409;
  return 400;
}

/** POST /api/workshop/quotations/[qid]/approve — approve a pending quotation. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ qid: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { qid } = await params;
    const quotationId = parseInt(qid, 10);
    if (isNaN(quotationId)) {
      return NextResponse.json({ success: false, error: 'Invalid quotation ID' }, { status: 400 });
    }

    const expectedRevision = await readExpectedRevision(request);
    if (expectedRevision === 'invalid') {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const existing = await getQuotationById(quotationId);
    if (!existing) return NextResponse.json({ success: false, error: 'Quotation not found' }, { status: 404 });

    // Route through the workflow engine when an instance exists for this quotation.
    // The QUOTATION projector writes quotations + workshop_jobs inside the engine
    // transaction, so we must NOT also run the inline UPDATE here on success.
    const instance = await engine.getInstanceForObject('QUOTATION', qid);
    if (instance) {
      // Bind the approval to the revision the approver reviewed. Read the revision
      // AFTER resolving the instance: a vendor amend cancels the open instance before
      // bumping the revision, so either this read sees the bump (409 here) or the
      // engine finds the instance already cancelled (409 below) — never a newer one.
      if (expectedRevision !== undefined && (await currentRevision(quotationId)) !== expectedRevision) {
        return NextResponse.json({ success: false, error: STALE_REVISION_MESSAGE }, { status: 409 });
      }
      const decided = await engine.approve({
        instanceId: instance.id,
        userId: user.userId,
        roles: rolesOf(user),
      });
      if (!decided.success) {
        return NextResponse.json(
          { success: false, error: decided.error ?? 'Failed to approve quotation' },
          { status: engineErrorStatus(decided.error) },
        );
      }
      logActionAudit(user, {
        action: 'UPDATE', module: 'workshop', recordTable: 'quotations', recordId: qid,
        fieldName: 'status', oldValue: existing.status, newValue: 'APPROVED',
        summary: `Approved quotation ${existing.quotationRef} for ${existing.vehicleRegno ?? 'vehicle'} — $${existing.totalAmount.toFixed(2)}`,
      }).catch((e) => console.error('[workshop quotation approve POST] audit failed:', e));
      afterQuotationDecided(quotationId, 'APPROVED')
        .catch((e) => console.error('[workshop quotation approve POST] vendor notify failed:', e));
      const data = await getQuotationById(quotationId);
      return NextResponse.json({ success: true, data });
    }

    // A vendor-portal quote must go through the engine: never decide it inline.
    if (existing.status.toUpperCase() === 'PENDING' && (await routeStuckVendorQuote(quotationId))) {
      return NextResponse.json({ success: false, error: VENDOR_ROUTING_MESSAGE }, { status: 409 });
    }

    // Legacy fallback (no engine instance — quotation created before the engine):
    // keep the original inline approve logic unchanged.
    // Assigned approver / approver-pool rule; legacy role check when no pool configured.
    const roles = rolesOf(user);
    const decision = await canDecideQuotation(user.userId, roles, existing.assignedApprover);
    const allowed = decision === 'LEGACY' ? await canDecideQuotationByPolicy(request) : decision;
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'This quotation is assigned to another approver' },
        { status: 403 },
      );
    }

    if (existing.status !== 'PENDING') {
      return NextResponse.json(
        { success: false, error: `Quotation is already ${existing.status.toLowerCase()}` },
        { status: 409 },
      );
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, quotationId)
      .input('approvedBy', sql.Int, user.userId)
      .query(`
        UPDATE quotations
        SET status = 'APPROVED', approved_by = @approvedBy, approved_at = SYSDATETIME(),
            rejection_reason = NULL, updated_at = SYSDATETIME()
        WHERE id = @id AND status = 'PENDING'
      `);
    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'Quotation is no longer pending' }, { status: 409 });
    }

    // Sync the parent workshop job's quotation fields.
    // NOTE: the quotation row is already APPROVED at this point — if this sync fails we
    // return 500 with partial state, and a retry will 409, so the job must be re-synced
    // manually. Acceptable tradeoff for now.
    if (existing.workshopJobId) {
      await db.workshopJob.update({
        where: { id: existing.workshopJobId },
        data: { quotationStatus: 'APPROVED', quotationAmount: existing.totalAmount },
      });
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'workshop', recordTable: 'quotations', recordId: qid,
      fieldName: 'status', oldValue: existing.status, newValue: 'APPROVED',
      summary: `Approved quotation ${existing.quotationRef} for ${existing.vehicleRegno ?? 'vehicle'} — $${existing.totalAmount.toFixed(2)}`,
    }).catch((e) => console.error('[workshop quotation approve POST] audit failed:', e));
    afterQuotationDecided(quotationId, 'APPROVED')
      .catch((e) => console.error('[workshop quotation approve POST] vendor notify failed:', e));

    const data = await getQuotationById(quotationId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('Failed to approve quotation:', error);
    return NextResponse.json({ success: false, error: 'Failed to approve quotation' }, { status: 500 });
  }
}
