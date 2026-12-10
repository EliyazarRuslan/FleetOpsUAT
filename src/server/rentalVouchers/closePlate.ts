/**
 * The plate a new Close rental voucher is created with (rental voucher split,
 * I1): the car coming back. Both create routes ask the same thing — a plate
 * is there, and it is a real one (the shared plate rule) — and store it in
 * the shared shape (no spaces or hyphens, upper case), so the Open lookup and
 * the voucher row agree.
 *
 * On a job, the job's own vehicle number is taken as it is (shared shape, not
 * pattern-checked — jobs hold numbers like `TBA` or two plates, R2/R16); only
 * a plate that differs from it (the car coming back on an Open-Close trip) is
 * checked. Without a job every plate is checked.
 */
import { normalizeVehiclePlate, parseVehiclePlate, VEHICLE_PLATE_MESSAGE } from '@/lib/vehiclePlate';

/** Asked when no plate came with a Close. */
export const CLOSE_PLATE_MISSING_MESSAGE = "Enter the car's plate first";

export type ClosePlate = { ok: true; plate: string } | { ok: false; error: string };

export function closePlateOf(raw: string | null | undefined, jobVehicleNumber: string | null = null): ClosePlate {
  if (!(raw ?? '').trim()) return { ok: false, error: CLOSE_PLATE_MISSING_MESSAGE };
  const jobs = normalizeVehiclePlate(jobVehicleNumber ?? '');
  if (jobs !== '' && normalizeVehiclePlate(raw ?? '') === jobs) return { ok: true, plate: jobs };
  const plate = parseVehiclePlate(raw);
  return plate ? { ok: true, plate } : { ok: false, error: VEHICLE_PLATE_MESSAGE };
}
