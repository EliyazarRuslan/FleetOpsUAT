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
import { hasEarlyJobSchema, insertEarlyJobLog, readEarlyJob, setEarlyJobTag } from './earlyJobStore';
import { logEarlyJobHistory } from './earlyJobHistory';

const SETTLED = new Set<string>(['ON_TIME', 'LATE', 'RESTORED']);

export async function applyAutoTag(
  executor: ClaimExecutor,
  jobId: string,
  actor: { email: string; name: string | null },
): Promise<{ log: 'TAGGED' | 'UNTAGGED'; jobTime: string | null } | null> {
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
