// Write-pool plumbing for the pre-open store (mirrors damageBilling/txn.ts and
// accidents/txn.ts): schema gate, then begin, run, commit — or roll back
// (logged, never masking the original error) and rethrow. Lock contention
// (deadlock victim 1205 / lock timeout 1222) surfaces as a typed BUSY 503 so
// clients retry. Never nested inside another domain's transaction.
import { getPool, getReadPool, sql } from '@/lib/db';
import { PreopenError } from './errors';
import { hasPreopenQcSchema } from './schema';

export type Exec = () => sql.Request;
export const txExec = (tx: sql.Transaction): Exec => () => new sql.Request(tx);

function errorNumber(error: unknown): number {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  return Number(e?.number ?? e?.originalError?.info?.number);
}

export const isLockContention = (error: unknown): boolean => [1205, 1222].includes(errorNumber(error));
export const isUniqueViolation = (error: unknown): boolean => [2601, 2627].includes(errorNumber(error));
export const isCheckViolation = (error: unknown): boolean => errorNumber(error) === 547;

/** Every store entry point calls this first: no schema → typed NOT_READY 404, nothing touched. */
export async function requirePreopenSchema(): Promise<void> {
  if (!(await hasPreopenQcSchema(await getReadPool()))) {
    throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
  }
}

export async function inPreopenTransaction<T>(work: (exec: Exec) => Promise<T>, label: string): Promise<T> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const out = await work(txExec(tx));
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error(`[preopen] ${label} rollback failed:`, e));
    if (isLockContention(error)) {
      console.error(`[preopen] ${label} lock contention:`, error);
      throw new PreopenError('BUSY', 'The pre-open check is busy — try again');
    }
    throw error;
  }
}
