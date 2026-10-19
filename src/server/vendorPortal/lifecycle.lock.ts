// Per-quotation serialisation for vendor mutations (spec §15 "Race"): an
// exclusive sp_getapplock held on a dedicated guard transaction for the whole
// pre-check → engine cancel → data transaction → routing sequence.
import { getPool, sql } from '@/lib/db';
import { VendorQuoteError } from './lifecycle.input';

/** sp_getapplock timed out / was refused: someone else is changing the same quote. */
export class QuoteLockBusy extends VendorQuoteError {
  constructor() {
    super('Another change to this quote is in progress — try again', 409);
    this.name = 'QuoteLockBusy';
  }
}

export const DEFAULT_LOCK_TIMEOUT_MS = 10_000;

/**
 * Run `fn` while holding an exclusive SQL Server app lock on `resource`. The
 * lock lives on a dedicated "guard" transaction (its own connection), so it
 * spans everything `fn` does — pre-checks, the engine cancel, the data
 * transaction and routing — and is released when the guard commits.
 */
export async function withAppLock<T>(resource: string, fn: () => Promise<T>, timeoutMs = DEFAULT_LOCK_TIMEOUT_MS): Promise<T> {
  const guard = new sql.Transaction(await getPool());
  await guard.begin();
  try {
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
    return await fn();
  } finally {
    await guard.commit().catch(async (e) => {
      console.error('[vendor-portal] app lock release failed:', e);
      await guard.rollback().catch(() => {});
    });
  }
}

/** Serialise every vendor mutation of one quotation (reconciler: timeoutMs 0, skip on QuoteLockBusy). */
export function withQuoteLock<T>(quotationId: number, fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
  return withAppLock(`vendor-quote:${quotationId}`, fn, timeoutMs);
}

/** Serialise supplementary creation per workshop job. */
export function withQuoteJobLock<T>(workshopJobId: string, fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
  return withAppLock(`vendor-quote-job:${workshopJobId}`, fn, timeoutMs);
}
