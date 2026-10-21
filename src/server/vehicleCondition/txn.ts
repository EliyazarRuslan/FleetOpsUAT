// Write-pool transaction wrapper for the condition store (mirrors
// vendorPortal/txn.ts): begin, run, commit — or roll back (logged, never
// masking the original error) and rethrow. Lock contention (deadlock victim
// 1205 / lock timeout 1222) surfaces as a typed BUSY 409 so clients retry.
import { getPool, sql } from '@/lib/db';
import { ConditionError, MSG } from './errors';

/** Milliseconds a locking statement waits before failing with 1222 (scoped via SET inside sp_executesql). */
export const CONDITION_LOCK_TIMEOUT_MS = 5_000;

function errorNumber(error: unknown): number {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  return Number(e?.number ?? e?.originalError?.info?.number);
}

export function isLockContention(error: unknown): boolean {
  const n = errorNumber(error);
  return n === 1205 || n === 1222;
}

/** SQL Server unique-key violation (2627 constraint / 2601 index). */
export function isUniqueViolation(error: unknown): boolean {
  const n = errorNumber(error);
  return n === 2627 || n === 2601;
}

export type Exec = () => sql.Request;
export const txExec = (tx: sql.Transaction): Exec => () => new sql.Request(tx);

export async function inConditionTransaction<T>(work: (tx: sql.Transaction) => Promise<T>, label: string): Promise<T> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const out = await work(tx);
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error(`[vehicle-condition] ${label} rollback failed:`, e));
    if (isLockContention(error)) {
      console.error(`[vehicle-condition] ${label} lock contention:`, error);
      throw new ConditionError('BUSY', MSG.busy);
    }
    throw error;
  }
}
