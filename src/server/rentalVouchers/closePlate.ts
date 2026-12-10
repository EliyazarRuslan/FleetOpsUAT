/**
 * The plate a new Close rental voucher is created with (rental voucher split,
 * I1): the car coming back. Both create routes ask the same thing — a plate
 * is there, and it is a real one (the shared plate rule) — and store it in
 * the shared shape (no spaces or hyphens, upper case), so the Open lookup and
 * the voucher row agree.
 */
import { parseVehiclePlate, VEHICLE_PLATE_MESSAGE } from '@/lib/vehiclePlate';

/** Asked when no plate came with a Close. */
export const CLOSE_PLATE_MISSING_MESSAGE = "Enter the car's plate first";

export type ClosePlate = { ok: true; plate: string } | { ok: false; error: string };

export function closePlateOf(raw: string | null | undefined): ClosePlate {
  if (!(raw ?? '').trim()) return { ok: false, error: CLOSE_PLATE_MISSING_MESSAGE };
  const plate = parseVehiclePlate(raw);
  return plate ? { ok: true, plate } : { ok: false, error: VEHICLE_PLATE_MESSAGE };
}
