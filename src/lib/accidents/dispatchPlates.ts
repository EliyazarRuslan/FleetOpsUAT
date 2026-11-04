/**
 * Which plates a new Command Center job dispatches — i.e. hands to a customer
 * — for the accident booking guard (spec 2026-10-23 §6).
 *
 *  - `replacementVehicle`, whenever the create sets one: it is the car the
 *    customer drives while theirs is away.
 *  - `vehicleNumber` only on an Open Rental job (OPEN_RENTAL, or the merged
 *    RETURNS lane while it has no replacement and so reads as Open): it is the
 *    rental vehicle being delivered.
 *
 * Every other lane (servicing / detailing slots, Breakdown, Close Rental,
 * Safekeeping, Waitlist…) carries the customer's own vehicle coming IN for
 * work — often the very car that had the accident — so it is never guarded.
 */
import { LEGACY_RENTAL_SLOT, OPEN_RENTAL_SLOT } from '@/lib/rentalState';

const plateText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * Whether the job's own `vehicleNumber` goes OUT to the customer as a rental:
 * OPEN_RENTAL, or the merged RETURNS lane while it has no replacement. Shared
 * with the pre-open delivery guard (src/lib/preopen/deliveryPlate.ts).
 */
export function opensRentalLane(
  timeSlot: string | null | undefined,
  fields: { replacementVehicle?: unknown },
): boolean {
  const lane = (timeSlot ?? '').trim().toUpperCase();
  return lane === OPEN_RENTAL_SLOT || (lane === LEGACY_RENTAL_SLOT && !plateText(fields.replacementVehicle));
}

export function dispatchedJobPlates(
  timeSlot: string | null | undefined,
  fields: { vehicleNumber?: unknown; replacementVehicle?: unknown },
): string[] {
  const replacement = plateText(fields.replacementVehicle);
  const own = opensRentalLane(timeSlot, fields) ? plateText(fields.vehicleNumber) : '';
  return [replacement, own].filter(Boolean);
}
