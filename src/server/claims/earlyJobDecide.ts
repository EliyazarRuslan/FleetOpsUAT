// Traffic's Early Job controls (D6): Untag, Restore, Re-tag. Money moves only
// when the $25 starts or stops paying AND the visit's report is filed — then
// the claim-amendment chain (WEB actor) adds or removes the `25`, so the claim
// row, timesheet, Job Statement and an APPROVED claim's Finance delta follow.
// The tag, the log row and the amendment commit in one transaction.
import { getPool, sql } from '@/lib/db';
import { auditAmendment, runAmendment, type AmendInput } from '@/server/detailing/amendReport';
import {
  EARLY_JOB_AMOUNT,
  earlyJobPays,
  type EarlyJobAction,
  type EarlyJobLog,
  type EarlyJobState,
} from '@/lib/claims/earlyStart';
import { reasonRequired, trafficTransition } from '@/lib/claims/earlyJobMachine';
import { tierAfterEarlyChange } from '@/lib/claims/earlyJobTier';
import type { ClaimExecutor } from './projectRunnerClaim';
import { resolveVisitEligibility } from './visitEligibility';
import { hasEarlyJobSchema, insertEarlyJobLog, mobileUserIdByEmail, readEarlyJob, setEarlyJobTag } from './earlyJobStore';
import { capConflict, EarlyJobError, lockCcrDay } from './earlyJobCap';
import { findEarlyReport, type EarlyReport, type EarlyReportTarget } from './earlyJobReport';
import { earlyVisitOf, type EarlyVisit } from './earlyJobVisit';
import { sgDateString } from '@/lib/sgTime';
import { toEarlyJobItem, type EarlyJobItem } from './earlyJobList';
import { logEarlyJobHistory } from './earlyJobHistory';

export interface EarlyJobActor {
  userId: number;
  email: string;
  fullName: string;
}

export interface DecideEarlyJobInput {
  jobId: string;
  action: EarlyJobAction;
  note: string | null;
  actor: EarlyJobActor;
}

export interface DecideEarlyJobResult {
  item: EarlyJobItem;
  changed: boolean;
}

type Amended = { newId: string; audit: () => void } | null;
type Applied = { item: EarlyJobItem; log: EarlyJobLog; amended: Amended };

const MIN_REASON = 3;
const sameEmail = (a: string | null, b: string) => Boolean(a && a.trim().toLowerCase() === b.trim().toLowerCase());

/** The SGT day the early visit counts in: its completion day, else the job day. */
function visitDay(completedAt: string | null, jobDate: string): string {
  const d = completedAt ? new Date(completedAt) : null;
  return d && !Number.isNaN(d.getTime()) ? sgDateString(d) : jobDate;
}

function guard(item: EarlyJobItem, input: DecideEarlyJobInput): void {
  if (sameEmail(item.ccrEmail, input.actor.email)) {
    throw new EarlyJobError('You cannot change the Early Job on your own visit', 403);
  }
  if (reasonRequired(item.state, input.action) && (input.note ?? '').trim().length < MIN_REASON) {
    throw new EarlyJobError('A reason is required', 400);
  }
}

/** The CCR the money belongs to: the current visit's CCR on a re-tag (the old log row may name a past one). */
async function ccrIdOf(executor: ClaimExecutor, item: EarlyJobItem, action: EarlyJobAction): Promise<string | null> {
  const byEmail = async () => (item.ccrEmail ? (await mobileUserIdByEmail(executor, item.ccrEmail)) ?? null : null);
  if (action === 'RETAG') return (await byEmail()) ?? item.mobileUserId;
  return item.mobileUserId ?? byEmail();
}

/** The report to amend is the departed CCR's, even if the visit was reassigned; a legacy NULL-seq report is attributable only while that CCR still holds the pair. */
async function reportTarget(executor: ClaimExecutor, early: EarlyVisit, ccrId: string | null): Promise<EarlyReportTarget> {
  const holder = early.ccrEmail ? (await mobileUserIdByEmail(executor, early.ccrEmail)) ?? null : null;
  const sameCcr = !ccrId || holder === ccrId;
  return { ...early, mobileUserId: ccrId ?? holder, ownPairs: sameCcr ? early.ownPairs : 0 };
}

async function assertCap(executor: ClaimExecutor, item: EarlyJobItem, ccrId: string | null): Promise<void> {
  if (!ccrId) return;
  await lockCcrDay(executor, ccrId, item.jobDate);
  const conflict = await capConflict(executor, { mobileUserId: ccrId, day: item.jobDate, jobId: item.jobId });
  if (conflict) throw new EarlyJobError(`${item.ccrName ?? 'This CCR'} ${conflict}. Untag that one first.`, 409);
}

async function amendIfFiled(
  executor: ClaimExecutor,
  item: EarlyJobItem,
  to: EarlyJobState,
  report: EarlyReport | null,
  early: EarlyVisit | null,
  input: DecideEarlyJobInput,
): Promise<Amended> {
  const pays = earlyJobPays(to);
  if (!report || !early || earlyJobPays(item.state) === pays) return null;
  const rule = await resolveVisitEligibility(
    executor, item.jobId,
    { email: report.ccrEmail ?? item.ccrEmail ?? '', name: report.ccrName ?? item.ccrName },
    'COMPLETED',
    { seq: early.seq, startedAt: early.startedAt, dayIso: visitDay(early.completedAt, item.jobDate) },
  );
  const tier = tierAfterEarlyChange(report.tier, pays, rule.allowed);
  if (tier === report.tier) return null;
  const amendment: AmendInput = {
    reportId: report.reportId,
    actor: { kind: 'WEB', userId: input.actor.userId, email: input.actor.email, fullName: input.actor.fullName },
    patch: { numberOfDetail: report.numberOfDetail, majorJobClaim: tier },
    changeReason: `Early Job $${EARLY_JOB_AMOUNT} ${pays ? 'added' : 'removed'} by ${input.actor.fullName}${input.note ? `: ${input.note}` : ''}`,
  };
  const done = await runAmendment(executor, amendment);
  return { newId: done.newId, audit: () => auditAmendment(amendment, done.target, done.newId) };
}

async function applyDecision(executor: ClaimExecutor, input: DecideEarlyJobInput): Promise<Applied> {
  const row = await readEarlyJob(executor, input.jobId, { lock: true });
  if (!row) throw new EarlyJobError('Job not found', 404);
  const item = toEarlyJobItem(row);
  guard(item, input);
  const step = trafficTransition(item.state, input.action, {
    departedAt: item.departedAt, startedAt: item.startedAt, jobDate: item.jobDate,
    jobTime: row.jobTime, timeSlot: row.timeSlot, status: row.status,
  });
  if (!step.ok) throw new EarlyJobError(step.error, 409);
  const ccrId = await ccrIdOf(executor, item, input.action);
  if (earlyJobPays(step.to)) await assertCap(executor, item, ccrId);
  const early = earlyVisitOf(row);
  const report = early ? await findEarlyReport(executor, item.jobId, await reportTarget(executor, early, ccrId)) : null;
  const amended = await amendIfFiled(executor, item, step.to, report, early, input);
  if (input.action !== 'RESTORE') await setEarlyJobTag(executor, item.jobId, input.action === 'RETAG', 'TRAFFIC');
  await insertEarlyJobLog(executor, {
    jobId: item.jobId, visitSeq: item.visitSeq, mobileUserId: ccrId,
    reportId: amended?.newId ?? report?.reportId ?? null, decision: step.log, note: input.note,
    eventAt: null, email: input.actor.email, name: input.actor.fullName,
  });
  const next: EarlyJobItem = {
    ...item, state: step.to, source: input.action === 'RESTORE' ? item.source : 'TRAFFIC', mobileUserId: ccrId, decidedBy: input.actor.fullName,
    decidedAt: new Date().toISOString(), note: input.note,
  };
  return { item: next, log: step.log, amended };
}

/** Untag / restore / re-tag one job — all-or-nothing. */
export async function decideEarlyJob(input: DecideEarlyJobInput): Promise<DecideEarlyJobResult> {
  const pool = await getPool();
  if (!(await hasEarlyJobSchema(pool))) throw new EarlyJobError('Early Job is not set up on this server yet', 409);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let applied: Applied;
  try {
    applied = await applyDecision({ request: () => new sql.Request(tx) }, input);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[early-job] decision rollback failed:', e));
    throw err;
  }
  applied.amended?.audit();
  logEarlyJobHistory({
    jobId: input.jobId, log: applied.log, detail: input.note,
    actorEmail: input.actor.email, actorName: input.actor.fullName,
  });
  return { item: applied.item, changed: true };
}
