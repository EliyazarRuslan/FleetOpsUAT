// Auto-tag on save (D3, R1): a job created or edited with Job Time up to 09:15
// becomes an Early Job; one moved later loses the tag while no visit has
// departed or started; a cancelled / failed job loses it at any time (R6).
// Never overrides Traffic's untag.
import { getPool } from '@/lib/db';
import { pushJobUpdated } from '@/server/events';
import { resolveActorName } from '@/server/detailing/jobActions';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { autoTagDecision } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { hasEarlyJobSchema, insertEarlyJobLog, readEarlyJob, setEarlyJobTag, type EarlyJobRow } from './earlyJobStore';
import { logEarlyJobHistory } from './earlyJobHistory';
import { filedEarlyJob25 } from './earlyJobReport';
import { earlyJobPays, earlyJobState } from '@/lib/claims/earlyStart';
import { recordJobAction } from '@/server/detailing/jobActions';

const SETTLED = new Set<string>(['ON_TIME', 'LATE', 'RESTORED']);

export type AutoTagResult =
  | { log: 'TAGGED' | 'UNTAGGED'; jobTime: string | null }
  /** Cancelled / failed after a paying visit was filed with the 25: nothing changes, Traffic decides. */
  | { log: 'KEPT'; jobTime: string | null; status: string };

const VOIDED = new Set(['CANCELLED', 'FAILED']);

/** R6 exception: a cancelled / failed job whose paying visit was already filed with the 25 is never taken back automatically. */
async function keepsFiledTwentyFive(executor: ClaimExecutor, row: EarlyJobRow): Promise<boolean> {
  if (!VOIDED.has((row.status ?? '').trim().toUpperCase())) return false;
  if (!earlyJobPays(earlyJobState(row.earlyJob, row.latest?.decision ?? null))) return false;
  return filedEarlyJob25(executor, row);
}

export async function applyAutoTag(
  executor: ClaimExecutor,
  jobId: string,
  actor: { email: string; name: string | null },
): Promise<AutoTagResult | null> {
  if (!(await hasEarlyJobSchema(executor))) return null;
  const row = await readEarlyJob(executor, jobId);
  if (!row) return null;
  const pairs = normalizeWorkshopScopes(row.pairsRaw);
  const decision = autoTagDecision({
    jobTime: row.jobTime,
    timeSlot: row.timeSlot,
    status: row.status,
    earlyJob: row.earlyJob,
    source: row.source,
    // Started = a pair is stamped, or the log already settled the $25 (a planner
    // clearing the stamps must not let a Job Time edit untag a settled job).
    anyVisitStarted:
      pairs.some((p) => Boolean(p.startedAt || p.departedAt)) ||
      SETTLED.has(row.latest?.decision ?? ''),
  });
  if (!decision) return null;
  if (decision === 'UNTAG' && (await keepsFiledTwentyFive(executor, row))) {
    return { log: 'KEPT', jobTime: row.jobTime, status: (row.status ?? '').trim().toUpperCase() };
  }
  const tagged = decision === 'TAG';
  const log = tagged ? 'TAGGED' : 'UNTAGGED';
  await setEarlyJobTag(executor, jobId, tagged, 'AUTO');
  await insertEarlyJobLog(executor, {
    jobId, visitSeq: null, mobileUserId: null, reportId: null, decision: log,
    note: null, eventAt: null, email: actor.email, name: actor.name,
  });
  return { log, jobTime: row.jobTime };
}

/** Route hook after a job save. Best-effort: never fails the save. */
export interface AutoTagActor {
  /** Web user id; null for a mobile caller (pass `name` instead). */
  userId: number | null;
  email: string;
  name?: string | null;
}

export async function autoTagAfterSave(jobId: string, actor: AutoTagActor): Promise<void> {
  try {
    const pool = await getPool();
    const name = actor.name
      ?? (actor.userId === null ? actor.email : await resolveActorName(actor.userId, actor.email).catch(() => actor.email));
    const result = await applyAutoTag(pool, jobId, { email: actor.email, name });
    if (!result) return;
    if (result.log === 'KEPT') {
      await recordJobAction({
        jobId,
        action: 'CLAIM_TIER_ADJUSTED',
        reason: `Job ${result.status === 'FAILED' ? 'failed' : 'cancelled'} — $25 kept on filed visit, Traffic to decide`,
        detail: null,
        actorEmail: actor.email,
        actorName: name,
      }).catch((err) => console.error('[early-job] kept-25 history failed:', err));
      pushJobUpdated({ id: jobId });
      return;
    }
    logEarlyJobHistory({
      jobId,
      log: result.log,
      detail: `Automatic — Job Time ${result.jobTime ?? 'blank'}`,
      actorEmail: actor.email,
      actorName: name,
    });
    pushJobUpdated({ id: jobId });
  } catch (err) {
    console.error('[early-job] auto-tag failed:', err);
  }
}
