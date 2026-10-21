// Write-pool transaction wrapper for the condition store (mirrors
// vendorPortal/txn.ts): begin, run, commit — or roll back (logged, never
// masking the original error) and rethrow. Lock contention (deadlock victim
// 1205 / lock timeout 1222) and request / pool timeouts (ETIMEOUT) surface as
// a typed BUSY 503 so clients (and the offline queue) retry.
//
// LOCK_TIMEOUT is set once per transaction, right after begin, as a session
// SET on the transaction's connection — so EVERY statement of the batch waits
// at most CONDITION_LOCK_TIMEOUT_MS — and reset to the server default (-1)
// before commit / rollback so a pooled connection never leaks the setting.
import { getPool, sql } from '@/lib/db';
import { ConditionError, MSG } from './errors';

/** Milliseconds any statement of a condition transaction waits for a lock before failing with 1222. */
export const CONDITION_LOCK_TIMEOUT_MS = 5_000;

/** Statement-scoped variant for statements that run on a caller's transaction (sp_executesql scope). */
export const LOCK_PREFIX = `SET LOCK_TIMEOUT ${CONDITION_LOCK_TIMEOUT_MS};`;

function errorNumber(error: unknown): number {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  return Number(e?.number ?? e?.originalError?.info?.number);
}

export function isLockContention(error: unknown): boolean {
  const n = errorNumber(error);
  return n === 1205 || n === 1222;
}

/** mssql request timeout (RequestError code ETIMEOUT) or a tarn pool-acquire TimeoutError. */
export function isTimeout(error: unknown): boolean {
  const e = error as { code?: unknown; name?: unknown; originalError?: { code?: unknown } };
  return e?.code === 'ETIMEOUT' || e?.originalError?.code === 'ETIMEOUT' || e?.name === 'TimeoutError';
}

export const isBusy = (error: unknown): boolean => isLockContention(error) || isTimeout(error);

/** SQL Server unique-key violation (2627 constraint / 2601 index). */
export function isUniqueViolation(error: unknown): boolean {
  const n = errorNumber(error);
  return n === 2627 || n === 2601;
}

export type Exec = () => sql.Request;
export const txExec = (tx: sql.Transaction): Exec => () => new sql.Request(tx);

/** Parameterless batch → session-level SET on the transaction's connection. */
async function setLockTimeout(tx: sql.Transaction, ms: number): Promise<void> {
  await new sql.Request(tx).batch(`SET LOCK_TIMEOUT ${Math.trunc(ms)};`);
}

export async function inConditionTransaction<T>(work: (tx: sql.Transaction) => Promise<T>, label: string): Promise<T> {
  let tx: sql.Transaction | null = null;
  try {
    tx = new sql.Transaction(await getPool());
    await tx.begin();
  } catch (error) {
    if (isBusy(error)) throw new ConditionError('BUSY', MSG.busy);
    throw error;
  }
  try {
    await setLockTimeout(tx, CONDITION_LOCK_TIMEOUT_MS);
    const out = await work(tx);
    await setLockTimeout(tx, -1);
    await tx.commit();
    return out;
  } catch (error) {
    const open = tx;
    await setLockTimeout(open, -1).catch((e) => console.error(`[vehicle-condition] ${label} lock-timeout reset failed:`, e));
    await open.rollback().catch((e) => console.error(`[vehicle-condition] ${label} rollback failed:`, e));
    if (isBusy(error)) {
      console.error(`[vehicle-condition] ${label} lock contention / timeout:`, error);
      throw new ConditionError('BUSY', MSG.busy);
    }
    throw error;
  }
}
