// Write-pool plumbing for the accident store: schema gate, transaction
// wrapper (begin, run, commit — or roll back, logged, never masking the
// original error) and the actor / id helpers every writer shares. Lock
// contention (1205 / 1222) surfaces as a typed BUSY 503 so clients retry.
import { randomBytes } from 'crypto';
import { getPool, getReadPool, sql } from '@/lib/db';
import { AccidentError } from './errors';
import { hasAccidentManagementSchema } from './schema';

export type Exec = () => sql.Request;
export const txExec = (tx: sql.Transaction): Exec => () => new sql.Request(tx);

/** Who did it — a web user, a mobile user, or both unknown (system). */
export interface Actor {
  userId?: number | null;
  mobileUserId?: string | null;
}

/** Same id shape as the existing accident routes (`c<time36><16 hex>`). */
export function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

function errorNumber(error: unknown): number {
  const e = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  return Number(e?.number ?? e?.originalError?.info?.number);
}

export const isLockContention = (error: unknown): boolean => [1205, 1222].includes(errorNumber(error));
export const isUniqueViolation = (error: unknown): boolean => [2601, 2627].includes(errorNumber(error));

/** Every store entry point calls this first: no schema → typed 503, nothing touched. */
export async function requireAccidentSchema(): Promise<void> {
  if (!(await hasAccidentManagementSchema(await getReadPool()))) {
    throw new AccidentError('SCHEMA', 'Accident management is not set up on this database yet');
  }
}

export async function inAccidentTransaction<T>(work: (exec: Exec) => Promise<T>, label: string): Promise<T> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const out = await work(txExec(tx));
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error(`[accidents] ${label} rollback failed:`, e));
    if (isLockContention(error)) {
      console.error(`[accidents] ${label} lock contention:`, error);
      throw new AccidentError('BUSY', 'The case is busy — try again');
    }
    throw error;
  }
}
