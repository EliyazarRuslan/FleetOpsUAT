// Write-pool transaction wrapper for damage assessments (mirrors
// accidents/txn.ts): begin, run, commit — or roll back (logged, never masking
// the original error) and rethrow. Lock contention (deadlock victim 1205 /
// lock timeout 1222) surfaces as a typed BUSY 503 so clients retry.
import { sql } from '@/lib/db';
import { DamageBillingError } from './errors';

export type Exec = () => sql.Request;
export const txExec = (tx: sql.Transaction): Exec => () => new sql.Request(tx);

function errorNumber(error: unknown): number {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  return Number(e?.number ?? e?.originalError?.info?.number);
}

export const isLockContention = (error: unknown): boolean => [1205, 1222].includes(errorNumber(error));
export const isUniqueViolation = (error: unknown): boolean => [2601, 2627].includes(errorNumber(error));
export const isCheckViolation = (error: unknown): boolean => errorNumber(error) === 547;

export async function inDamageTransaction<T>(
  pool: sql.ConnectionPool, work: (exec: Exec) => Promise<T>, label: string,
): Promise<T> {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const out = await work(txExec(tx));
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error(`[damage-billing] ${label} rollback failed:`, e));
    if (isLockContention(error)) {
      console.error(`[damage-billing] ${label} lock contention:`, error);
      throw new DamageBillingError('BUSY', 'The assessment is busy — try again');
    }
    throw error;
  }
}
