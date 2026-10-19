// Release a workshop job to its vendor (spec §4, §5.2; plan Task 2.8): ensure
// the workshop job, resolve the vendor, create the empty AWAITING_VENDOR
// ORIGINAL quotation, then e-mail the vendor's users AFTER commit.
// Callers wrap releaseToVendor in .catch(console.error) — release never fails
// the report/save that triggered it.
// Lock order (global, see lifecycle.lock.ts): app locks vendor-release:<plate>
// → vendor-quote-job:<jobId> (lock pool) → data tx: ORIGINAL quotation row →
// workshop_jobs row last. Lock contention answers SKIPPED 'busy' (release) or
// 409 (assignVendor).
import { getPool, sql } from '@/lib/db';
import { resolveVendorByName } from '@/lib/vendorPortal/vendorName';
import { syncDetailingToWorkshop } from '@/server/sync/detailingToWorkshop';
import { hasVendorPortalSchema } from './schema';
import { vendorPortalEnabled } from './session';
import { notifyVendorReleased, type VendorReleasedNotice } from './notify';
import {
  activeWorkshopVendors, findJobOriginal, insertAwaitingQuotation, readWorkshopJob,
  repointWithdrawnOriginal, setJobVendor, setQuotationVendor,
} from './releaseSql';
import { QuoteLockBusy, isLockContention, jobLockName, withLockGuard, withQuoteJobLock } from './lifecycle.lock';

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
const BUSY_MESSAGE = 'Busy — please try again';

const isBusy = (error: unknown): boolean => error instanceof QuoteLockBusy || isLockContention(error);

/** Per-vehicle release lock key: the plate (unique in the vehicle master), else the detailing job id. */
async function vehicleLockName(pool: Awaited<ReturnType<typeof getPool>>, detailingJobId: string): Promise<string> {
  const plate = await pool
    .request()
    .input('id', sql.NVarChar(100), detailingJobId)
    .query('SELECT vehicle_number FROM fc_detailing_jobs WHERE id = @id');
  const vehicle = String((plate.recordset as Record<string, unknown>[] | undefined)?.[0]?.vehicle_number ?? '').trim().toUpperCase();
  return `vendor-release:${vehicle || detailingJobId}`;
}

type Synced = Awaited<ReturnType<typeof syncDetailingToWorkshop>>;

async function releaseInTx(
  tx: sql.Transaction,
  args: { workshopName: string | null; releasedBy: number | null },
  synced: Synced & { workshopJobId: string },
): Promise<TxOutcome> {
  const job = await readWorkshopJob(tx, synced.workshopJobId);
  if (!job) return { result: { kind: 'SKIPPED', reason: 'workshop job not found' }, notice: null };

  // Any ORIGINAL (even WITHDRAWN) is the job's original: never a second one.
  const existing = await findJobOriginal(tx, job.id);
  if (existing) return { result: { kind: 'ALREADY_RELEASED', quotationId: existing.id }, notice: null };

  const vendors = await activeWorkshopVendors(tx);
  const kept = job.vendorId && vendors.some((v) => v.id === job.vendorId) ? job.vendorId : null;
  // A reused active job keeps its own workshop (the sync never renames it).
  const name = synced.action === 'create' ? (args.workshopName ?? job.workshopName) : (job.workshopName ?? args.workshopName);
  const vendorId = kept ?? resolveVendorByName(name, vendors);
  if (!vendorId) return { result: { kind: 'VENDOR_NOT_SET', workshopJobId: job.id }, notice: null };

  const quotationId = await insertAwaitingQuotation(tx, job, vendorId, args.releasedBy);
  if (vendorId !== job.vendorId) await setJobVendor(tx, job.id, vendorId); // job row last
  return {
    result: { kind: 'RELEASED', quotationId, vendorId },
    notice: { quotationId, vendorId, vehicleNumber: job.vehicleNumber, workshopJobId: job.id },
  };
}

/** Idempotent. Ensures the workshop job, resolves the vendor, creates an AWAITING_VENDOR quotation, notifies vendor users after commit. */
export async function releaseToVendor(args: {
  detailingJobId: string;
  workshopName: string | null;
  releasedBy: number | null;
}): Promise<ReleaseResult> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) return { kind: 'SKIPPED', reason: 'schema' };

  let outcome: TxOutcome;
  try {
    outcome = await withLockGuard(async (guard) => {
      await guard.acquire(await vehicleLockName(pool, args.detailingJobId), RELEASE_LOCK_TIMEOUT_MS);
      // Uses its own connections; runs under the vehicle lock, before any row lock.
      const synced = await syncDetailingToWorkshop(args.detailingJobId);
      const workshopJobId = synced.workshopJobId;
      if (!workshopJobId) return { result: { kind: 'SKIPPED', reason: synced.reason ?? 'no workshop job' }, notice: null };
      // Same job lock as the vendor supplementary paths: no duplicate ORIGINAL.
      await guard.acquire(jobLockName(workshopJobId));
      return inTransaction(pool, (tx) => releaseInTx(tx, args, { ...synced, workshopJobId }));
    });
  } catch (error) {
    if (!isBusy(error)) throw error;
    console.error(`[vendor-portal] release busy for detailing job ${args.detailingJobId}; skipped`, error);
    return { kind: 'SKIPPED', reason: 'busy' };
  }

  notifyAfterCommit(outcome.notice);
  return outcome.result;
}

async function assignInTx(
  tx: sql.Transaction,
  args: { workshopJobId: string; vendorId: string; actorUserId: number },
): Promise<TxOutcome> {
  const job = await readWorkshopJob(tx, args.workshopJobId);
  if (!job) throw new ReleaseError('Workshop job not found', 404);

  const vendors = await activeWorkshopVendors(tx);
  if (!vendors.some((v) => v.id === args.vendorId)) throw new ReleaseError('Workshop vendor not found', 404);

  const existing = await findJobOriginal(tx, job.id);
  const status = existing?.status.toUpperCase();
  if (existing && status !== 'AWAITING_VENDOR' && status !== 'WITHDRAWN') {
    throw new ReleaseError('Quote already submitted — cannot change the vendor', 409);
  }

  let quotationId: number;
  let changed: boolean;
  if (existing) {
    quotationId = existing.id;
    changed = existing.vendorId !== args.vendorId;
    if (changed && status === 'WITHDRAWN') {
      // Reuse the withdrawn original for the new vendor (never a second ORIGINAL).
      if ((await repointWithdrawnOriginal(tx, existing.id, args.vendorId)) !== 1) {
        throw new ReleaseError('Quote changed meanwhile — try again', 409);
      }
    } else if (changed) {
      await setQuotationVendor(tx, existing.id, args.vendorId);
    }
  } else {
    quotationId = await insertAwaitingQuotation(tx, job, args.vendorId, args.actorUserId);
    changed = true;
  }
  if (args.vendorId !== job.vendorId) await setJobVendor(tx, job.id, args.vendorId); // job row last
  return {
    result: { kind: 'RELEASED', quotationId, vendorId: args.vendorId },
    notice: changed
      ? { quotationId, vendorId: args.vendorId, vehicleNumber: job.vehicleNumber, workshopJobId: job.id }
      : null,
  };
}

/** CCE picks/changes the vendor while the ORIGINAL quotation is AWAITING_VENDOR or WITHDRAWN (or none exists yet). */
export async function assignVendor(args: {
  workshopJobId: string;
  vendorId: string;
  actorUserId: number;
}): Promise<ReleaseResult> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) throw new ReleaseError('Vendor portal database not set up', 503);

  let outcome: TxOutcome;
  try {
    outcome = await withQuoteJobLock(args.workshopJobId, () => inTransaction(pool, (tx) => assignInTx(tx, args)));
  } catch (error) {
    if (!isBusy(error)) throw error;
    console.error(`[vendor-portal] assign vendor busy for workshop job ${args.workshopJobId}`, error);
    throw new ReleaseError(BUSY_MESSAGE, 409);
  }

  notifyAfterCommit(outcome.notice);
  return outcome.result;
}
