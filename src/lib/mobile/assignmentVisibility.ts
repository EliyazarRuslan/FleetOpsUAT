import type { AssignmentCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * Breakdown/recovery work surfaces on the Recovery tab — its case card and the
 * Recoveries Form both live there. The Assignments tab (list AND the "Active"
 * stat above it) must exclude it, or every recovery double-counts:
 *
 *   - BREAKDOWN case cards (the Recovery tab's shared pool shows every one);
 *   - recovery-lane detailing jobs — planner BREAKDOWN slot, or a CRSR job
 *     ref (some lane jobs lose their slot when moved/edited, so the slot
 *     alone is not a reliable marker).
 *
 * EXCEPTION 1 — later-added scopes: only the ORIGINAL recovery scope (visit
 * seq 1, the pair the SRT starts) belongs to the Recovery flow. Any scope the
 * CCE adds afterwards (seq > 1) is detailing work, so the job surfaces on the
 * Jobs tab for whoever holds such an open pair.
 *
 * EXCEPTION 2 — the return leg: once Traffic presses Ready to Return and
 * assigns the "Returning of Vehicle" visit, that visit is CCR work, so the
 * job surfaces on the Jobs tab for the assigned CCR (the Recovery tab shows
 * the case under Completed by then). Only the CCR holding an open return
 * visit sees it.
 */
export function showsOnAssignmentsTab(a: AssignmentCard): boolean {
  if (a.type === 'BREAKDOWN') return false;
  const ref = (a.detailNo ?? a.jobRef ?? '').toUpperCase();
  const recoveryLane = a.timeSlot === 'BREAKDOWN' || ref.startsWith('CRSR');
  if (!recoveryLane) return true;
  const laterScopeMine = (a.workshopPairs ?? []).some(
    (p) =>
      p.mine &&
      !p.completed &&
      !p.unsuccessful &&
      (p.seq ?? 1) > 1 &&
      !isReturnVehicleScope(p.scope),
  );
  if (laterScopeMine) return true;
  return (
    (a.status ?? '').toUpperCase() === 'READY_RETURN' &&
    (a.workshopPairs ?? []).some(
      (p) => p.mine && !p.completed && isReturnVehicleScope(p.scope),
    )
  );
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
