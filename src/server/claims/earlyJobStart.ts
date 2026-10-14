// R3: a Start with no Depart on a SCHEDULED Early Job counts as late. Called
// by the Start route after it stamps the visit. Best-effort by design — Start
// must never fail over the $25; if this misses, the job stays SCHEDULED and
// the report submit still strips the $25 (only ON_TIME / RESTORED pay).
import { getPool } from '@/lib/db';
import { pushJobUpdated } from '@/server/events';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyJobState } from '@/lib/claims/earlyStart';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import { hasEarlyJobSchema, insertLateIfScheduled, readEarlyJob } from './earlyJobStore';
import { logEarlyJobHistory } from './earlyJobHistory';
import type { DepartCaller } from './earlyJobDepart';

const NOTE = 'Started without Depart';

export async function markLateOnStart(jobId: string, caller: DepartCaller): Promise<void> {
  try {
    const pool = await getPool();
    if (!(await hasEarlyJobSchema(pool))) return;
    const row = await readEarlyJob(pool, jobId);
    if (!row || earlyJobState(row.earlyJob, row.latest?.decision ?? null) !== 'SCHEDULED') return;
    const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
    const seq = earlyVisitSeq(pairs, row.jobRef, row.timeSlot);
    const pair = pairs.find((p) => p.seq === seq);
    const mine = pair && pairIsMine(pair, (caller.fullName ?? '').trim().toLowerCase(), caller.email.trim().toLowerCase());
    if (!pair?.startedAt || pair.departedAt || !mine) return;
    const inserted = await insertLateIfScheduled(pool, {
      jobId, visitSeq: seq, mobileUserId: caller.id, reportId: null, decision: 'LATE',
      note: NOTE, eventAt: new Date(pair.startedAt), email: caller.email, name: caller.fullName,
    });
    if (!inserted) return; // a concurrent Start or a Depart settled it first
    logEarlyJobHistory({ jobId, log: 'LATE', detail: NOTE, actorEmail: caller.email, actorName: caller.fullName });
    pushJobUpdated({ id: jobId });
  } catch (err) {
    console.error('[early-job] start-without-depart check failed:', err);
  }
}
