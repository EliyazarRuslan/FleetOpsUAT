// What the mobile form shows for the caller's visit (D7): the Early Job state
// when their current visit is the job's early visit, UNTAGGED otherwise (they
// can still Depart, with no money effect), null when they have no visit or the
// job is on the recovery lane (SRT, no Depart).
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  CAP_NOTE_PREFIX,
  EARLY_JOB_AMOUNT,
  EARLY_JOB_CUTOFF,
  EARLY_JOB_DEPART_OPENS,
  earlyJobState,
  type EarlyJobView,
} from '@/lib/claims/earlyStart';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import type { CcrIdentity } from './visitDay';
import { currentVisitOf } from './visitEligibility';
import { hasEarlyJobSchema, readEarlyJob, readEarlyJobs, type EarlyJobRow } from './earlyJobStore';

export function earlyJobViewFor(row: EarlyJobRow, who: CcrIdentity): EarlyJobView | null {
  if ((row.timeSlot ?? '').trim().toUpperCase() === 'BREAKDOWN') return null;
  const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
  const mine = currentVisitOf(pairs, who);
  if (!mine || mine.seq === null) return null;
  const pair = pairs.find((p) => p.seq === mine.seq);
  const isEarlyVisit = earlyVisitSeq(pairs, row.jobRef, row.timeSlot) === mine.seq;
  const state = isEarlyVisit ? earlyJobState(row.earlyJob, row.latest?.decision ?? null) : 'UNTAGGED';
  return {
    state,
    departedAt: pair?.departedAt ?? null,
    cutoff: EARLY_JOB_CUTOFF,
    opensAt: EARLY_JOB_DEPART_OPENS,
    amount: EARLY_JOB_AMOUNT,
    capReached: state === 'LATE' && (row.latest?.note ?? '').startsWith(CAP_NOTE_PREFIX),
  };
}

export async function loadEarlyJobView(
  executor: ClaimExecutor,
  jobId: string,
  who: CcrIdentity,
): Promise<EarlyJobView | null> {
  if (!(await hasEarlyJobSchema(executor))) return null;
  const row = await readEarlyJob(executor, jobId);
  return row ? earlyJobViewFor(row, who) : null;
}

/** New card objects with `earlyJob` set — one read for the whole feed. */
export async function attachEarlyJobs<T extends { type: string; id: string }>(
  executor: ClaimExecutor,
  cards: readonly T[],
  who: CcrIdentity,
): Promise<(T & { earlyJob?: EarlyJobView | null })[]> {
  if (!(await hasEarlyJobSchema(executor))) return [...cards];
  const ids = cards.filter((c) => c.type === 'DETAILING').map((c) => c.id);
  const byId = new Map((await readEarlyJobs(executor, ids)).map((r) => [r.jobId, r]));
  return cards.map((c) => {
    const row = byId.get(c.id);
    return row ? { ...c, earlyJob: earlyJobViewFor(row, who) } : c;
  });
}
