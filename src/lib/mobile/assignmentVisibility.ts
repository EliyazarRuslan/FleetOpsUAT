import type { AssignmentCard, MobileWorkshopPair } from '@/lib/mobile/types';

/**
 * Recovery-lane jobs (planner BREAKDOWN slot) surface on the Recovery tab —
 * their case card already shows there, and the Recoveries Form opens from that
 * tab. The Assignments tab (list AND the "Active" stat above it) must exclude
 * them, or every recovery double-counts.
 *
 * Breakdown/accident CASES arrive as a shared pool (every SRT sees every open
 * case, so web-created breakdowns appear without a dispatch step) — the Jobs
 * tab shows only the ones dispatched to the caller (`mine`). The full pool
 * lives on the Recovery tab.
 */
export function showsOnAssignmentsTab(a: AssignmentCard): boolean {
  if (a.type === 'DETAILING') return a.timeSlot !== 'BREAKDOWN';
  return a.mine !== false;
}

/**
 * A dispatch row grants a CCR ACCESS to a job, but an open job belongs in
 * their Active queue only while they are still involved in it:
 *
 *   - a workshop pair is theirs (`mine`), or
 *   - no pair is attributed to anyone yet — the dispatch itself is then the
 *     assignment, or
 *   - pick-up-by / attended-by names them.
 *
 * When every attributed pair belongs to OTHER CCRs and neither name field is
 * the caller's, their dispatch is stale — the planner reassigned the work —
 * and the job must leave their queue even though the dispatch row is still
 * DISPATCHED (reassignment flows didn't always cancel the old row).
 */
export function isStillInvolved(
  job: {
    workshopPairs: Pick<MobileWorkshopPair, 'ccr' | 'mine'>[];
    pickUpBy: string | null;
    attendedBy: string | null;
  },
  callerName: string | null,
): boolean {
  if (job.workshopPairs.some((p) => p.mine)) return true;

  const anyAttributed = job.workshopPairs.some((p) => (p.ccr ?? '').trim() !== '');
  if (!anyAttributed) return true;

  const me = (callerName ?? '').trim().toLowerCase();
  if (me === '') return false;
  const named = (v: string | null) => (v ?? '').trim().toLowerCase();
  return named(job.pickUpBy) === me || named(job.attendedBy) === me;
}
