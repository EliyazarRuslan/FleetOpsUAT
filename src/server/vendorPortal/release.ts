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

/** Idempotent. Ensures the workshop job, resolves the vendor, creates an AWAITING_VENDOR quotation, notifies vendor users after commit. */
export async function releaseToVendor(args: {
  detailingJobId: string;
  workshopName: string | null;
  releasedBy: number | null;
}): Promise<ReleaseResult> {
  const pool = await getPool();
  if (!(await hasVendorPortalSchema(pool))) return { kind: 'SKIPPED', reason: 'schema' };

  // Uses its own connection — must run before our transaction takes locks.
  const synced = await syncDetailingToWorkshop(args.detailingJobId);
  const workshopJobId = synced.workshopJobId;
  if (!workshopJobId) return { kind: 'SKIPPED', reason: synced.reason ?? 'no workshop job' };

  const { result, notice } = await inTransaction(pool, async (tx) => {
    const job = await lockWorkshopJob(tx, workshopJobId);
    if (!job) return { result: { kind: 'SKIPPED', reason: 'workshop job not found' }, notice: null };

    const existing = await findOpenOriginal(tx, job.id);
    if (existing) return { result: { kind: 'ALREADY_RELEASED', quotationId: existing.id }, notice: null };

    const vendors = await activeWorkshopVendors(tx);
    const kept = job.vendorId && vendors.some((v) => v.id === job.vendorId) ? job.vendorId : null;
    const vendorId = kept ?? resolveVendorByName(args.workshopName ?? job.workshopName, vendors);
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
