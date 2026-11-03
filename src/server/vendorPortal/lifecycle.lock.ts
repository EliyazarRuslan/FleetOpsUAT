// Serialisation for vendor-portal writes (spec §15 "Race").
//
// GLOBAL LOCK ORDER — every vendor-portal path (vendor lifecycle, staff
// release/assign) takes locks in this order and never the reverse, which keeps
// it deadlock-free against the approval projector (projections/quotation.ts:
// instance row → quotation row → workshop_jobs row):
//   1. app locks, on one guard transaction from the dedicated lock pool:
//        vendor-release:<plate>            (releaseToVendor only)
//        → vendor-quote-job:<workshopJobId> (release/assign, supplementary paths)
//        → vendor-quote:<quotationId>       (vendor quote mutations)
//   2. engine instance row — engine.cancelForObject, its own transaction
//   3. data transaction: the target quotation row (UPDLOCK) — never a set of
//      quotations, never the job row first
//   4. workshop_jobs row — written last in the data transaction
// The guard connection comes from getLockPool() (max 4, bounded acquire), not
// the write pool, so lock holders cannot starve the connections their own work
// needs; a saturated or unreachable lock pool is answered as "busy".
import { getLockPool, sql } from '@/lib/db';
import { MSG, VendorQuoteError } from './lifecycle.input';

/** An app lock (or the lock pool itself) is unavailable: someone else is changing the same thing. */
export class QuoteLockBusy extends VendorQuoteError {
  constructor(message = 'Another change to this quote is in progress — try again') {
    super(message, 409);
    this.name = 'QuoteLockBusy';
  }
}

export const DEFAULT_LOCK_TIMEOUT_MS = 3_000;

/** Deadlock victim (1205) or lock request timeout (1222). */
export function isLockContention(error: unknown): boolean {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  const n = Number(e?.number ?? e?.originalError?.info?.number);
  return n === 1205 || n === 1222;
}

export interface LockGuard {
  /** Take an exclusive app lock (in global order); throws QuoteLockBusy on timeout. */
  acquire(resource: string, timeoutMs?: number): Promise<void>;
}

async function getApplock(guard: sql.Transaction, resource: string, timeoutMs: number): Promise<void> {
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

/**
 * Open a guard transaction on the lock pool, let `fn` acquire app locks on it
 * (incrementally, e.g. after learning a job id), and release them all when the
 * guard commits. Pool acquire / begin failures surface as QuoteLockBusy.
 */
export async function withLockGuard<T>(
  fn: (guard: LockGuard) => Promise<T>,
  defaultTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
): Promise<T> {
  let guard: sql.Transaction | null = null;
  try {
    try {
      guard = new sql.Transaction(await getLockPool());
      await guard.begin();
    } catch (error) {
      guard = null;
      console.error('[vendor-portal] lock pool unavailable:', error);
      throw new QuoteLockBusy(MSG.busy);
    }
    const g = guard;
    return await fn({ acquire: (resource, timeoutMs) => getApplock(g, resource, timeoutMs ?? defaultTimeoutMs) });
  } finally {
    if (guard) {
      const g = guard;
      await g.commit().catch(async (e) => {
        console.error('[vendor-portal] app lock release failed:', e);
        await g.rollback().catch(() => {});
      });
    }
  }
}

/** Run `fn` holding exclusive app locks on `resources`, acquired in the given order. */
export function withAppLocks<T>(
  resources: readonly string[],
  fn: () => Promise<T>,
  timeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
): Promise<T> {
  return withLockGuard(async (guard) => {
    // Sequential on purpose: app locks must be taken in the documented global order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- lock order matters; one guard connection
    for (const resource of resources) await guard.acquire(resource);
    return fn();
  }, timeoutMs);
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

/** Serialise supplementary creation / release / vendor assignment per workshop job. */
export function withQuoteJobLock<T>(workshopJobId: string, fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
  return withAppLocks([jobLockName(workshopJobId)], fn, timeoutMs);
}
