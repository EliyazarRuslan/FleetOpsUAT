// Release a workshop job to its vendor (spec §4, §5.2; plan Task 2.8): ensure
// the workshop job, resolve the vendor, create the empty AWAITING_VENDOR
// ORIGINAL quotation, then e-mail the vendor's users AFTER commit.
// Callers wrap releaseToVendor in .catch(console.error) — release never fails
// the report/save that triggered it.
import { getPool, sql } from '@/lib/db';
import { resolveVendorByName } from '@/lib/vendorPortal/vendorName';
import { syncDetailingToWorkshop } from '@/server/sync/detailingToWorkshop';
import { hasVendorPortalSchema } from './schema';
import { vendorPortalEnabled } from './session';
import { notifyVendorReleased, type VendorReleasedNotice } from './notify';
import {
  activeWorkshopVendors, findOpenOriginal, insertAwaitingQuotation, lockWorkshopJob,
  setJobVendor, setQuotationVendor,
} from './releaseSql';

export { normaliseVendorName, resolveVendorByName } from '@/lib/vendorPortal/vendorName';

export type ReleaseResult =
  | { kind: 'RELEASED'; quotationId: number; vendorId: string }
  | { kind: 'VENDOR_NOT_SET'; workshopJobId: string }
  | { kind: 'ALREADY_RELEASED'; quotationId: number }
  | { kind: 'SKIPPED'; reason: string };

/** Refusal with an HTTP status for the staff API (assignVendor). */
export class ReleaseError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ReleaseError';
  }
}

type TxOutcome = { result: ReleaseResult; notice: VendorReleasedNotice | null };

async function inTransaction(pool: Awaited<ReturnType<typeof getPool>>, work: (tx: sql.Transaction) => Promise<TxOutcome>): Promise<TxOutcome> {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const outcome = await work(tx);
    await tx.commit();
    return outcome;
  } catch (error) {
    await tx.rollback().catch((rollbackError) => console.error('[vendor-portal] release rollback failed:', rollbackError));
    throw error;
  }
}

/** Post-commit, fire-and-forget; skipped while the portal is switched off. */
function notifyAfterCommit(notice: VendorReleasedNotice | null): void {
  if (!notice || !vendorPortalEnabled()) return;
  notifyVendorReleased(notice).catch((err) => console.error('[vendor-portal] release notify failed:', err));
}

export const RELEASE_LOCK_TIMEOUT_MS = 10_000;

/**
 * Serialise releases per vehicle. The applock is owned by the release
 * transaction, so it covers syncDetailingToWorkshop (which runs on its own
 * connections in between) and is released by commit/rollback — no
 * session-lock bookkeeping on a pooled connection. Keyed by plate (unique in
 * the vehicle master), falling back to the detailing job id. False on timeout.
 */
async function lockVehicleRelease(tx: sql.Transaction, detailingJobId: string): Promise<boolean> {
  const plate = await new sql.Request(tx)
    .input('id', sql.NVarChar(100), detailingJobId)
    .query('SELECT vehicle_number FROM fc_detailing_jobs WHERE id = @id');
  const vehicle = String((plate.recordset as Record<string, unknown>[] | undefined)?.[0]?.vehicle_number ?? '').trim().toUpperCase();
  const lock = await new sql.Request(tx)
    .input('resource', sql.NVarChar(255), `vendor-release:${vehicle || detailingJobId}`)
    .input('timeout', sql.Int, RELEASE_LOCK_TIMEOUT_MS)
    .query(`DECLARE @result int;
      EXEC @result = sys.sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = @timeout;
      SELECT @result AS result;`);
  const result = Number((lock.recordset as Record<string, unknown>[] | undefined)?.[0]?.result);
  return Number.isFinite(result) && result >= 0;
}

/** Idempotent. Ensures the workshop job, resolves the vendor, creates an AWAITING_VENDOR quotation, notifies vendor users after commit. */
export async function releaseToVendor(args: {
  detailingJobId: string;
  workshopName: string | null;
  releasedBy: number | null;
}): Promise<ReleaseResult> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) return { kind: 'SKIPPED', reason: 'schema' };

  const { result, notice } = await inTransaction(pool, async (tx) => {
    if (!(await lockVehicleRelease(tx, args.detailingJobId))) {
      console.error(`[vendor-portal] release busy for detailing job ${args.detailingJobId}; skipped`);
      return { result: { kind: 'SKIPPED', reason: 'busy' }, notice: null };
    }
    // Uses its own connection; runs under our applock but before we lock rows.
    const synced = await syncDetailingToWorkshop(args.detailingJobId);
    if (!synced.workshopJobId) return { result: { kind: 'SKIPPED', reason: synced.reason ?? 'no workshop job' }, notice: null };

    const job = await lockWorkshopJob(tx, synced.workshopJobId);
    if (!job) return { result: { kind: 'SKIPPED', reason: 'workshop job not found' }, notice: null };

    const existing = await findOpenOriginal(tx, job.id);
    if (existing) return { result: { kind: 'ALREADY_RELEASED', quotationId: existing.id }, notice: null };

    const vendors = await activeWorkshopVendors(tx);
    const kept = job.vendorId && vendors.some((v) => v.id === job.vendorId) ? job.vendorId : null;
    // A reused active job keeps its own workshop (the sync never renames it).
    const name = synced.action === 'create' ? (args.workshopName ?? job.workshopName) : (job.workshopName ?? args.workshopName);
    const vendorId = kept ?? resolveVendorByName(name, vendors);
    if (!vendorId) return { result: { kind: 'VENDOR_NOT_SET', workshopJobId: job.id }, notice: null };

    if (vendorId !== job.vendorId) await setJobVendor(tx, job.id, vendorId);
    const quotationId = await insertAwaitingQuotation(tx, job, vendorId, args.releasedBy);
    return {
      result: { kind: 'RELEASED', quotationId, vendorId },
      notice: { quotationId, vendorId, vehicleNumber: job.vehicleNumber, workshopJobId: job.id },
    };
  });

  notifyAfterCommit(notice);
  return result;
}

/** CCE picks/changes the vendor while the ORIGINAL quotation is AWAITING_VENDOR (or none exists yet). */
export async function assignVendor(args: {
  workshopJobId: string;
  vendorId: string;
  actorUserId: number;
}): Promise<ReleaseResult> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) throw new ReleaseError('Vendor portal database not set up', 503);

  const { result, notice } = await inTransaction(pool, async (tx) => {
    const job = await lockWorkshopJob(tx, args.workshopJobId);
    if (!job) throw new ReleaseError('Workshop job not found', 404);

    const vendors = await activeWorkshopVendors(tx);
    if (!vendors.some((v) => v.id === args.vendorId)) throw new ReleaseError('Workshop vendor not found', 404);

    const existing = await findOpenOriginal(tx, job.id);
    if (existing && existing.status !== 'AWAITING_VENDOR') {
      throw new ReleaseError('Quote already submitted — cannot change the vendor', 409);
    }

    if (args.vendorId !== job.vendorId) await setJobVendor(tx, job.id, args.vendorId);
    let quotationId: number;
    let changed: boolean;
    if (existing) {
      quotationId = existing.id;
      changed = existing.vendorId !== args.vendorId;
      if (changed) await setQuotationVendor(tx, existing.id, args.vendorId);
    } else {
      quotationId = await insertAwaitingQuotation(tx, job, args.vendorId, args.actorUserId);
      changed = true;
    }
    return {
      result: { kind: 'RELEASED', quotationId, vendorId: args.vendorId },
      notice: changed
        ? { quotationId, vendorId: args.vendorId, vehicleNumber: job.vehicleNumber, workshopJobId: job.id }
        : null,
    };
  });

  notifyAfterCommit(notice);
  return result;
}
