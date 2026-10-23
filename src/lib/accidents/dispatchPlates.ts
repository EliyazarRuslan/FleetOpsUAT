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

export function dispatchedJobPlates(
  timeSlot: string | null | undefined,
  fields: { vehicleNumber?: unknown; replacementVehicle?: unknown },
): string[] {
  const replacement = plateText(fields.replacementVehicle);
  const lane = (timeSlot ?? '').trim().toUpperCase();
  const opensRental = lane === OPEN_RENTAL_SLOT || (lane === LEGACY_RENTAL_SLOT && !replacement);
  const own = opensRental ? plateText(fields.vehicleNumber) : '';
  return [replacement, own].filter(Boolean);
}
