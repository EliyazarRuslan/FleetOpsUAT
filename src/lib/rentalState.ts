/**
 * Rental state for jobs sitting in the planner's Open / Close Rental lane.
 *
 * There is deliberately NO `close_rental` column and no CLOSE_RENTAL lane. The
 * state is DERIVED from the replacement vehicle already on the job:
 *
 *   in the RETURNS lane, no replacement plate  → Open Rental
 *   in the RETURNS lane, replacement plate set → Close Rental
 *
 * That makes the transition the business asked for automatic in both
 * directions and impossible to desync: every assign path
 * (/api/vehicle-availability/assign-replacement, PATCH /api/fleet/replacements
 * with replacementFor) already writes fc_detailing_jobs.replacement_vehicle,
 * and every unassign path (/api/fleet/replacements/unassign, the same PATCH
 * clearing replacementFor) already NULLs it. No write path needs to remember
 * to flip a second field, so none can forget.
 *
 * Distinct from isOpenRentalDetailingJob() in @/lib/openRental, which answers a
 * different question — "is this job an Open Rental HANDOFF" for the mobile /
 * runner / close-rental-sync surfaces, keyed on job scope. This module is about
 * which half of the planner's merged rental lane a row is showing in, so it
 * keys on lane membership only: every job a CCE put in that lane carries a
 * rental state, whatever its scope text says.
 */

/** The single lane that holds both open and close rentals. */
export const RENTAL_LANE_SLOT = 'RETURNS';

export type RentalState = 'OPEN_RENTAL' | 'CLOSE_RENTAL';

export const RENTAL_STATE_LABEL: Record<RentalState, string> = {
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
};

/** True for the merged Open / Close Rental lane. */
export function isRentalLane(timeSlot: string | null | undefined): boolean {
  return (timeSlot ?? '').trim().toUpperCase() === RENTAL_LANE_SLOT;
}

/**
 * Rental state of a job, or null when it is not in the rental lane at all —
 * callers use null to mean "show no pill, and never flip anything here".
 */
export function rentalStateOf(job: {
  timeSlot?: string | null;
  replacementVehicle?: string | null;
}): RentalState | null {
  if (!isRentalLane(job.timeSlot)) return null;
  return hasReplacement(job.replacementVehicle) ? 'CLOSE_RENTAL' : 'OPEN_RENTAL';
}

/** A replacement plate is "on the job" only when it is real, non-blank text. */
export function hasReplacement(replacementVehicle: string | null | undefined): boolean {
  return (replacementVehicle ?? '').trim() !== '';
}
