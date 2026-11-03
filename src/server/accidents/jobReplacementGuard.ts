// Booking guard for a replacement plate typed straight onto a Command Center
// job (PATCH /api/detailing `replacementVehicle`, spec 2026-10-23 §6). Only a
// NEW or CHANGED plate is a dispatch — clearing it, or re-saving the plate the
// job already carries, is not. Flag off = no read at all.
import { getReadPool, sql } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import type { AuthUser } from '@/types/auth';
import { BOOKING_CLEAR, guardBooking, type BookingGuard } from './bookingHold';

export async function guardReplacementPlateChange(
  user: AuthUser, jobId: string, newPlate: string, rawOverride: unknown,
): Promise<BookingGuard> {
  if (!accidentSasEnabled()) return BOOKING_CLEAR;
  const plate = normalizeVehiclePlate(newPlate);
  if (!plate) return BOOKING_CLEAR;
  const r = await (await getReadPool()).request()
    .input('id', sql.VarChar(100), jobId)
    .query<{ replacement_vehicle: string | null }>('SELECT replacement_vehicle FROM fc_detailing_jobs WHERE id = @id');
  if (normalizeVehiclePlate(r.recordset[0]?.replacement_vehicle ?? '') === plate) return BOOKING_CLEAR;
  return guardBooking(user, [plate], rawOverride);
}
