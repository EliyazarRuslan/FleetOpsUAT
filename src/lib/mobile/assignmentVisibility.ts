import type { AssignmentCard } from '@/lib/mobile/types';

/**
 * Recovery-lane jobs (planner BREAKDOWN slot) surface on the Recovery tab —
 * their case card already shows there, and the Recoveries Form opens from that
 * tab. The Assignments tab (list AND the "Active" stat above it) must exclude
 * them, or every recovery double-counts.
 */
export function showsOnAssignmentsTab(a: AssignmentCard): boolean {
  return !(a.type === 'DETAILING' && a.timeSlot === 'BREAKDOWN');
}
