// Depart (D4-D6, R2-R4): one tap per visit, before Start. The SERVER clock
// decides (R2): a queued offline tap is stamped at receive time and the phone's
// own time is kept only as `departReportedAt` so Traffic can see it. Stamps the
// caller's open pair; on the job's early visit a SCHEDULED Early Job becomes
// ON_TIME (before 08:30, cap permitting) or LATE. Depart on any other job is
// recorded with no money effect.
import { getPool, sql } from '@/lib/db';
import { fmtSgTime } from '@/lib/sgTime';
import { pushJobUpdated } from '@/server/events';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  CAP_NOTE_PREFIX,
  EARLY_JOB_DEPART_OPENS,
  earlyJobState,
  type EarlyJobLog,
  type EarlyJobState,
} from '@/lib/claims/earlyStart';
import { departOutcome, departWindowOpen, resolveDepartInstant } from '@/lib/claims/earlyJobTime';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { hasEarlyJobSchema, insertEarlyJobLog, readEarlyJob, writePairs, type EarlyJobRow } from './earlyJobStore';
import { capConflict, EarlyJobError, lockCcrDay } from './earlyJobCap';
import { logEarlyJobHistory } from './earlyJobHistory';

export interface DepartCaller {
  id: string;
  email: string;
  fullName: string | null;
}

export interface DepartInput {
  jobId: string;
  caller: DepartCaller;
  /** Phone tap time (ISO) of a queued offline Depart — informational only, never settles the $25. */
  tappedAt: string | null;
  now: Date;
}

export interface DepartResult {
  /** Server-stamped Depart instant (ISO) — of the first tap on a replay. */
  departedAt: string;
  state: EarlyJobState;
  /** NO_EFFECT: untagged job, a later visit, or a replay of an earlier Depart. */
  outcome: 'ON_TIME' | 'LATE' | 'NO_EFFECT';
  capReached: boolean;
}

type Pair = WorkshopScopePair & { seq: number };
type Settled = { log: EarlyJobLog | null; note: string | null };
type Applied = { result: DepartResult; settled: Settled; changed: boolean; offlineNote: string | null };

function callerOpenPair(pairs: readonly Pair[], caller: DepartCaller): Pair | undefined {
  const name = (caller.fullName ?? '').trim().toLowerCase();
  const email = caller.email.trim().toLowerCase();
  return pairs.find((p) => pairIsMine(p, name, email) && p.completed !== true && p.unsuccessful !== true);
}

const offlineNoteOf = (reportedAt: Date | null): string | null =>
  reportedAt ? `Departed offline — phone says ${fmtSgTime(reportedAt)}` : null;

/** SCHEDULED to ON_TIME / LATE, only on the job's early visit (Q1), cap-checked (R4). */
async function settle(
  executor: ClaimExecutor,
  row: EarlyJobRow,
  pairs: readonly Pair[],
  seq: number,
  callerId: string,
  at: Date,
  offlineNote: string | null,
): Promise<Settled> {
  const state = earlyJobState(row.earlyJob, row.latest?.decision ?? null);
  if (state !== 'SCHEDULED' || earlyVisitSeq(pairs, row.jobRef, row.timeSlot) !== seq) return { log: null, note: null };
  if (departOutcome(at, row.jobDate) === 'LATE') return { log: 'LATE', note: offlineNote };
  await lockCcrDay(executor, callerId, row.jobDate);
  const conflict = await capConflict(executor, { mobileUserId: callerId, day: row.jobDate, jobId: row.jobId });
  if (!conflict) return { log: 'ON_TIME', note: null };
  return { log: 'LATE', note: [`${CAP_NOTE_PREFIX} — ${conflict}`, offlineNote].filter(Boolean).join('; ') };
}

async function applyDepart(executor: ClaimExecutor, input: DepartInput): Promise<Applied> {
  const row = await readEarlyJob(executor, input.jobId, { lock: true });
  if (!row) throw new EarlyJobError('Job not found', 404);
  const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
  const pair = callerOpenPair(pairs, input.caller);
  if (!pair) throw new EarlyJobError('You have no open visit on this job', 409);
  const before = earlyJobState(row.earlyJob, row.latest?.decision ?? null);
  if (pair.departedAt) {
    const result: DepartResult = { departedAt: pair.departedAt, state: before, outcome: 'NO_EFFECT', capReached: false };
    return { result, settled: { log: null, note: null }, changed: false, offlineNote: null };
  }
  if (pair.startedAt) throw new EarlyJobError('This visit has already started — Depart comes before Start', 409);
  const { at, reportedAt } = resolveDepartInstant(input.now, input.tappedAt);
  if (!departWindowOpen(at, row.jobDate)) {
    throw new EarlyJobError(`Depart opens at ${EARLY_JOB_DEPART_OPENS} on the job day (${row.jobDate})`, 409);
  }
  const departedAt = at.toISOString();
  const by = input.caller.fullName || input.caller.email;
  const stamp = { departedAt, departedBy: by, ...(reportedAt ? { departReportedAt: reportedAt.toISOString() } : {}) };
  await writePairs(executor, row.jobId, pairs.map((p) => (p.seq === pair.seq ? { ...p, ...stamp } : p)));
  const offlineNote = offlineNoteOf(reportedAt);
  const settled = await settle(executor, row, pairs, pair.seq, input.caller.id, at, offlineNote);
  if (settled.log) {
    await insertEarlyJobLog(executor, {
      jobId: row.jobId, visitSeq: pair.seq, mobileUserId: input.caller.id, reportId: null,
      decision: settled.log, note: settled.note, eventAt: at, email: input.caller.email, name: by,
    });
  }
  const state = settled.log ? earlyJobState(true, settled.log) : before;
  const outcome = settled.log === 'ON_TIME' || settled.log === 'LATE' ? settled.log : 'NO_EFFECT';
  const capReached = Boolean(settled.note?.startsWith(CAP_NOTE_PREFIX));
  return { result: { departedAt, state, outcome, capReached }, settled, changed: true, offlineNote };
}

/** Record a Depart tap - all-or-nothing, then history + live refresh. */
export async function departVisit(input: DepartInput): Promise<DepartResult> {
  const pool = await getPool();
  if (!(await hasEarlyJobSchema(pool))) throw new EarlyJobError('Depart is not set up on this server yet', 409);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let applied: Applied;
  try {
    applied = await applyDepart({ request: () => new sql.Request(tx) }, input);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[early-job] depart rollback failed:', e));
    throw err;
  }
  const { result, settled, changed, offlineNote } = applied;
  if (settled.log) {
    logEarlyJobHistory({
      jobId: input.jobId, log: settled.log,
      detail: settled.note ?? [`Departed ${fmtSgTime(result.departedAt)}`, offlineNote].filter(Boolean).join(' — '),
      actorEmail: input.caller.email, actorName: input.caller.fullName,
    });
  }
  if (changed) pushJobUpdated({ id: input.jobId });
  return result;
}
