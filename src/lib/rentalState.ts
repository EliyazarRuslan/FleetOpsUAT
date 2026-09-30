/**
 * Rental lanes on the planner — the "Open / Close Rental" section holds four
 * user-chosen time_slot values (2026-09-30):
 *
 *   RETURNS       Open / Close Rental (merged; Open vs Close derived from the plate)
 *   OPEN_RENTAL   Open Rental
 *   CLOSE_RENTAL  Close Rental
 *   SAFEKEEPING   Safekeeping Vehicle
 *
 * The lane IS the state now: whichever lane a CCE puts a job in is what its
 * pill says. One automatic move remains (the old business rule): assigning a
 * replacement to an Open Rental job moves it to Close Rental, and removing
 * the replacement moves a Close Rental job back — see
 * src/server/detailing/rentalState.ts. Safekeeping is never moved.
 *
 * RETURNS is the pre-split merged lane, kept as a live choice: a job placed
 * there reads Open (no plate) or Close (plate) and is shown folded into the
 * matching lane on the board. scripts/backfill-rental-lanes.ts can move such
 * rows to explicit lanes if ever wanted.
 *
 * Distinct from isOpenRentalDetailingJob() in @/lib/openRental, which answers
 * "is this job an Open Rental HANDOFF" for the mobile / runner / close-rental
 * sync surfaces.
 */

export const OPEN_RENTAL_SLOT = 'OPEN_RENTAL';
export const CLOSE_RENTAL_SLOT = 'CLOSE_RENTAL';
export const SAFEKEEPING_SLOT = 'SAFEKEEPING';
/** The merged "Open / Close Rental" lane — state derived from the plate. */
export const LEGACY_RENTAL_SLOT = 'RETURNS';

/** The three lanes under the "Open / Close Rental" section, in display order. */
export const RENTAL_GROUP_SLOTS = [OPEN_RENTAL_SLOT, CLOSE_RENTAL_SLOT, SAFEKEEPING_SLOT] as const;

/** Every time_slot value that belongs to the rental section (incl. merged RETURNS). */
export const RENTAL_SECTION_SLOTS: readonly string[] = [...RENTAL_GROUP_SLOTS, LEGACY_RENTAL_SLOT];

/** The rental-section lanes as a SQL literal list — built from constants only,
 *  never user input, so it is safe to inline in a query. */
export const RENTAL_SECTION_SQL_LIST = RENTAL_SECTION_SLOTS.map((s) => `'${s}'`).join(', ');

export type RentalState = 'OPEN_RENTAL' | 'CLOSE_RENTAL' | 'SAFEKEEPING';

export const RENTAL_STATE_LABEL: Record<RentalState, string> = {
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
  SAFEKEEPING: 'Safekeeping',
};

const norm = (slot: string | null | undefined) => (slot ?? '').trim().toUpperCase();

/** True for any lane in the rental section (the three lanes or legacy RETURNS). */
export function isRentalLane(timeSlot: string | null | undefined): boolean {
  return RENTAL_SECTION_SLOTS.includes(norm(timeSlot));
}

/** A replacement plate is "on the job" only when it is real, non-blank text. */
export function hasReplacement(replacementVehicle: string | null | undefined): boolean {
  return (replacementVehicle ?? '').trim() !== '';
}

/**
 * Rental state of a job, or null when it is not in the rental section —
 * callers use null to mean "show no pill". The lane decides; a legacy
 * RETURNS row still derives from its replacement plate.
 */
export function rentalStateOf(job: {
  timeSlot?: string | null;
  replacementVehicle?: string | null;
}): RentalState | null {
  const slot = norm(job.timeSlot);
  if (slot === OPEN_RENTAL_SLOT || slot === CLOSE_RENTAL_SLOT || slot === SAFEKEEPING_SLOT) return slot;
  if (slot === LEGACY_RENTAL_SLOT) return hasReplacement(job.replacementVehicle) ? 'CLOSE_RENTAL' : 'OPEN_RENTAL';
  return null;
}

/** The lane a job should move to after its replacement changed, or null to stay put. */
export function laneAfterReplacementChange(
  timeSlot: string | null | undefined,
  replacementAssigned: boolean,
): string | null {
  const slot = norm(timeSlot);
  if (replacementAssigned) {
    return slot === OPEN_RENTAL_SLOT || slot === LEGACY_RENTAL_SLOT ? CLOSE_RENTAL_SLOT : null;
  }
  return slot === CLOSE_RENTAL_SLOT || slot === LEGACY_RENTAL_SLOT ? OPEN_RENTAL_SLOT : null;
}

/**
 * Split a board's slot buckets into the three rental lanes, folding any
 * legacy RETURNS rows into Open / Close by their replacement plate.
 */
export function rentalLaneBuckets<T extends { replacementVehicle?: string | null }>(
  slots: Readonly<Record<string, readonly T[] | undefined>>,
): Record<RentalState, T[]> {
  const legacy = slots[LEGACY_RENTAL_SLOT] ?? [];
  return {
    OPEN_RENTAL: [...(slots[OPEN_RENTAL_SLOT] ?? []), ...legacy.filter((j) => !hasReplacement(j.replacementVehicle))],
    CLOSE_RENTAL: [...(slots[CLOSE_RENTAL_SLOT] ?? []), ...legacy.filter((j) => hasReplacement(j.replacementVehicle))],
    SAFEKEEPING: [...(slots[SAFEKEEPING_SLOT] ?? [])],
  };
}
