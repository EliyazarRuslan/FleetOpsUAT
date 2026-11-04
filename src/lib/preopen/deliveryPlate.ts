/**
 * The own vehicle a new Command Center job hands to a customer, for the pre-open
 * delivery guard (spec 2026-11-02 §7). This is exactly the `own` half of
 * `dispatchedJobPlates` (src/lib/accidents/dispatchPlates.ts), never the
 * replacement half: replacement assigns are not guarded (decision E6).
 *
 * A RETURNS job with a replacement reads as Close Rental — the own vehicle is
 * coming back in — so it yields null.
 */
import { opensRentalLane } from '@/lib/accidents/dispatchPlates';

export function openRentalDeliveryPlate(
  timeSlot: string | null | undefined,
  fields: { vehicleNumber?: unknown; replacementVehicle?: unknown },
): string | null {
  if (!opensRentalLane(timeSlot, fields)) return null;
  const plate = typeof fields.vehicleNumber === 'string' ? fields.vehicleNumber.trim() : '';
  return plate || null;
}
