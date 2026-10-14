// One early $25 per CCR per SGT day (R4), serialised per CCR-day.
import { sql } from '@/lib/db';
import type { ClaimExecutor } from './projectRunnerClaim';
import { payingJobForCcrDay } from './earlyJobStore';

export class EarlyJobError extends Error {
  constructor(message: string, public readonly status: 400 | 403 | 404 | 409 | 500) {
    super(message);
    this.name = 'EarlyJobError';
  }
}

/** Exclusive applock on early-job:<ccr>:<day> for the open transaction. */
export async function lockCcrDay(executor: ClaimExecutor, mobileUserId: string, day: string): Promise<void> {
  const r = await executor.request()
    .input('resource', sql.NVarChar(255), `early-job:${mobileUserId}:${day}`)
    .query<{ rc: number }>(`
      DECLARE @rc INT;
      EXEC @rc = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      SELECT @rc AS rc;
    `);
  const rc = r.recordset[0]?.rc ?? -1;
  // -999 = sp_getapplock called outside a transaction: a programming error, not contention.
  if (rc === -999) throw new EarlyJobError('lock not taken — no transaction', 500);
  if (rc < 0) {
    throw new EarlyJobError('Another Early Job change for this CCR is in progress — try again', 409);
  }
}

/** Why this CCR cannot hold another early $25 on `day`, or null when free. */
export async function capConflict(
  executor: ClaimExecutor,
  args: { mobileUserId: string; day: string; jobId: string },
): Promise<string | null> {
  const other = await payingJobForCcrDay(executor, {
    mobileUserId: args.mobileUserId, day: args.day, excludeJobId: args.jobId,
  });
  return other ? `already has the early $25 on ${other.vehicleNumber ?? 'another job'} for ${args.day}` : null;
}
