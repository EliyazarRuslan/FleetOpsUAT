// Serialisation for vendor quotation mutations (spec §15 "Race").
//
// GLOBAL LOCK ORDER — every vendor-portal path takes locks in this order and
// never the reverse, which keeps it deadlock-free against the approval
// projector (projections/quotation.ts: instance row → quotation row →
// workshop_jobs row):
//   1. app locks, on a guard transaction from the dedicated lock pool:
//        vendor-quote-job:<workshopJobId>  (only when a SUPPLEMENTARY is involved)
//        → vendor-quote:<quotationId>
//   2. engine instance row — engine.cancelForObject, its own transaction
//   3. data transaction: the target quotation row (UPDLOCK) — never a set of
//      quotations, never the job row first
//   4. workshop_jobs row — written last in the data transaction
// The guard connection comes from getLockPool() (max 4), not the write pool,
// so lock holders cannot starve the connections their own work needs.
import { getLockPool, sql } from '@/lib/db';
import { VendorQuoteError } from './lifecycle.input';

/** sp_getapplock timed out / was refused: someone else is changing the same quote. */
export class QuoteLockBusy extends VendorQuoteError {
  constructor() {
    super('Another change to this quote is in progress — try again', 409);
    this.name = 'QuoteLockBusy';
  }
}

export const DEFAULT_LOCK_TIMEOUT_MS = 3_000;

/**
 * Run `fn` while holding exclusive SQL Server app locks on `resources`
 * (acquired in the given order). The locks live on one guard transaction, so
 * they span everything `fn` does and are released when the guard commits.
 */
export async function withAppLocks<T>(
  resources: readonly string[],
  fn: () => Promise<T>,
  timeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
): Promise<T> {
  const guard = new sql.Transaction(await getLockPool());
  await guard.begin();
  try {
    for (const resource of resources) {
      const r = await new sql.Request(guard)
        .input('resource', sql.NVarChar(255), resource)
        .input('timeout', sql.Int, timeoutMs)
        .query(`
          DECLARE @rc INT;
          EXEC @rc = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive',
                                   @LockOwner = 'Transaction', @LockTimeout = @timeout;
          SELECT @rc AS rc;
        `);
      const rc = Number((r.recordset as Record<string, unknown>[] | undefined)?.[0]?.rc);
      if (!Number.isFinite(rc) || rc < 0) throw new QuoteLockBusy();
    }
    return await fn();
  } finally {
    await guard.commit().catch(async (e) => {
      console.error('[vendor-portal] app lock release failed:', e);
      await guard.rollback().catch(() => {});
    });
  }
}

export const quoteLockName = (quotationId: number) => `vendor-quote:${quotationId}`;
export const jobLockName = (workshopJobId: string) => `vendor-quote-job:${workshopJobId}`;

/**
 * Serialise every vendor mutation of one quotation (reconciler: timeoutMs 0,
 * skip on QuoteLockBusy). Pass `workshopJobId` when the quotation is
 * SUPPLEMENTARY: the job lock is then taken first.
 */
export function withQuoteLock<T>(
  quotationId: number,
  fn: () => Promise<T>,
  timeoutMs?: number,
  workshopJobId?: string | null,
): Promise<T> {
  const resources = workshopJobId ? [jobLockName(workshopJobId), quoteLockName(quotationId)] : [quoteLockName(quotationId)];
  return withAppLocks(resources, fn, timeoutMs);
}

/** Serialise supplementary creation per workshop job. */
export function withQuoteJobLock<T>(workshopJobId: string, fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
  return withAppLocks([jobLockName(workshopJobId)], fn, timeoutMs);
}
