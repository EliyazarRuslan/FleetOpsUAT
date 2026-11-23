// Dashboard readings — odometer + fuel/EV level + dashboard photo, captured on
// mobile at visit Start (customer vehicle) and at replacement handover/return.
// Client-safe: shared by the mobile sheet, the API routes and Command Center.
// Spec: docs/superpowers/specs/2026-09-30-dashboard-readings-design.md
import { z } from 'zod';
import { MILEAGE_MAX } from './mileage';

export type ReadingRole = 'USER' | 'REPLACEMENT';
/** START = read at visit Start (either vehicle); COLLECTED = customer vehicle read when the CCR
 *  took it mid-visit (Start was spent on the replacement); HANDOVER = replacement given to the
 *  customer; RETURN = replacement collected back, or the customer vehicle handed back. */
export type ReadingCheckpoint = 'START' | 'COLLECTED' | 'HANDOVER' | 'RETURN';
export type Energy = 'FUEL' | 'EV';

/** Gauge positions, 0 = E … 8 = F (fuel is stored in eighths). */
export const FUEL_LABELS = ['E', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'F'] as const;
export const FUEL_EIGHTHS_MAX = FUEL_LABELS.length - 1;

/** A dashboard photo older than this before the check is flagged "Old photo". */
export const STALE_PHOTO_MS = 12 * 60 * 60 * 1000;

/** EV plates read battery %, every other fuel type reads the fuel gauge. */
export function energyFor(fuelTypeCode: string | null | undefined): Energy {
  return fuelTypeCode === 'ELECTRIC' ? 'EV' : 'FUEL';
}

/** Device-minted id: letters, digits, `_`, `-`, `:` only (reused as a photo tag). */
const clientId = z.string().trim().regex(/^[A-Za-z0-9_:-]{1,100}$/, 'Invalid reading id');

/** One complete check. The energy value must match the energy kind. */
export const readingInputSchema = z
  .object({
    odometer: z.number().int().min(1).max(MILEAGE_MAX),
    energy: z.enum(['FUEL', 'EV']),
    fuelEighths: z.number().int().min(0).max(FUEL_EIGHTHS_MAX).nullish(),
    batteryPct: z.number().int().min(0).max(100).nullish(),
    photoTakenAt: z.string().datetime().nullish(),
    clientReadingId: clientId,
  })
  .superRefine((r, ctx) => {
    if (r.energy === 'FUEL' && r.fuelEighths == null) {
      ctx.addIssue({ code: 'custom', path: ['fuelEighths'], message: 'Fuel level is required' });
    }
    if (r.energy === 'EV' && r.batteryPct == null) {
      ctx.addIssue({ code: 'custom', path: ['batteryPct'], message: 'Battery level is required' });
    }
  });

export type ReadingInput = z.infer<typeof readingInputSchema>;

type EnergyValue = { energy: Energy; fuelEighths: number | null | undefined; batteryPct: number | null | undefined };

/** "1/2" for fuel, "82%" for EV. */
export function formatEnergy(r: EnergyValue): string {
  if (r.energy === 'EV') return r.batteryPct == null ? '—' : `${r.batteryPct}%`;
  return r.fuelEighths == null ? '—' : FUEL_LABELS[r.fuelEighths] ?? '—';
}

/** A picked file's own date as ISO — gallery photos keep their original date. */
export function photoTakenAtFrom(lastModifiedMs: number): string | null {
  return Number.isFinite(lastModifiedMs) && lastModifiedMs > 0 ? new Date(lastModifiedMs).toISOString() : null;
}

/** The photo's own date is more than {@link STALE_PHOTO_MS} before the check. */
export function isStalePhoto(photoTakenAt: string | null | undefined, capturedAt: string): boolean {
  if (!photoTakenAt) return false;
  const taken = new Date(photoTakenAt).getTime();
  const at = new Date(capturedAt).getTime();
  return Number.isFinite(taken) && Number.isFinite(at) && at - taken > STALE_PHOTO_MS;
}

/** Fraction label for a count of eighths, reduced ("2/8" → "1/4"). */
function eighthsLabel(n: number): string {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(n, 8);
  return `${n / g}/${8 / g}`;
}

/** Handover → return change, e.g. "3/8 tank used" / "30% battery used"; null if not comparable. */
export function fuelUsed(out: EnergyValue, back: EnergyValue): string | null {
  if (out.energy !== back.energy) return null;
  if (out.energy === 'EV') {
    if (out.batteryPct == null || back.batteryPct == null) return null;
    const d = out.batteryPct - back.batteryPct;
    return d >= 0 ? `${d}% battery used` : `Charged ${-d}%`;
  }
  if (out.fuelEighths == null || back.fuelEighths == null) return null;
  const d = out.fuelEighths - back.fuelEighths;
  if (d === 0) return 'No change';
  return d > 0 ? `${eighthsLabel(d)} tank used` : `Topped up ${eighthsLabel(-d)}`;
}

/** One filed check as the API returns it (fc_vehicle_readings + its photo). */
export interface ReadingView {
  role: ReadingRole;
  checkpoint: ReadingCheckpoint;
  visitSeq: number | null;
  vehicleNo: string | null;
  odometer: number;
  energy: Energy;
  fuelEighths: number | null;
  batteryPct: number | null;
  photoTakenAt: string | null;
  /** Null until the dashboard photo lands (it may upload after the reading). */
  photoUrl: string | null;
  capturedBy: string | null;
  capturedAt: string;
}

/** Replacement usage between handover and return; null until both exist. */
export function replacementUsage(readings: readonly ReadingView[]): { km: number; energy: string | null } | null {
  const out = readings.find((r) => r.role === 'REPLACEMENT' && r.checkpoint === 'HANDOVER');
  const back = readings.find((r) => r.role === 'REPLACEMENT' && r.checkpoint === 'RETURN');
  if (!out || !back) return null;
  return { km: Math.max(0, back.odometer - out.odometer), energy: fuelUsed(out, back) };
}
