import type { AssignmentCard, MobileWorkshopPair } from '@/lib/mobile/types';

/**
 * Breakdown/recovery work surfaces on the Recovery tab — its case card and the
 * Recoveries Form both live there. The Assignments tab (list AND the "Active"
 * stat above it) must exclude it, or every recovery double-counts:
 *
 *   - BREAKDOWN case cards (the Recovery tab's shared pool shows every one);
 *   - recovery-lane detailing jobs — planner BREAKDOWN slot, or a CRSR job
 *     ref (some lane jobs lose their slot when moved/edited, so the slot
 *     alone is not a reliable marker).
 */
export function showsOnAssignmentsTab(a: AssignmentCard): boolean {
  if (a.type === 'BREAKDOWN') return false;
  if (a.timeSlot === 'BREAKDOWN') return false;
  const ref = (a.detailNo ?? a.jobRef ?? '').toUpperCase();
  return !ref.startsWith('CRSR');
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
