import { fmtNumber } from '@/lib/format/number';

// Odometer readings — shared by the mobile Start gate, the start API and the
// Command Center. The fleet master keeps service mileage as free text
// (fc_fleet_listing.last_servicing_mileage NVARCHAR(50): "79858", "79,858",
// "#N/A"), so every reading goes through parseMileage before it is compared.

/** Odometer ceiling — anything above is a typo, not a vehicle. */
export const MILEAGE_MAX = 2_000_000;

/** A service due within this many km shows as "due soon". */
const DUE_SOON_KM = 1_000;

/** Whole-km reading from fleet text or a typed value; null when unusable. */
export function parseMileage(raw: unknown): number | null {
  let n: number;
  if (typeof raw === 'number') {
    n = raw;
  } else if (typeof raw === 'string') {
    const cleaned = raw.replace(/,/g, '').replace(/\s*km$/i, '').trim();
    if (!/^\d+$/.test(cleaned)) return null;
    n = Number(cleaned);
  } else {
    return null;
  }
  return Number.isInteger(n) && n > 0 && n <= MILEAGE_MAX ? n : null;
}

/** "79,858" — en-SG grouping, no unit. */
export function formatKm(km: number): string {
  return fmtNumber(km);
}

/** Error message for a typed Current Mileage, or null when it is valid.
 *  `floorLabel` names the floor in the message (default: last servicing). */
export function validateCurrentMileage(
  input: string,
  floorKm: number | null,
  floorLabel = 'the last servicing mileage',
): string | null {
  if (!input.trim()) return 'Current mileage is required to start the job.';
  const km = parseMileage(input);
  if (km == null) return `Enter the odometer reading as a whole number (max ${formatKm(MILEAGE_MAX)} km).`;
  if (floorKm != null && km < floorKm) {
    return `Cannot be less than ${floorLabel} (${formatKm(floorKm)} km).`;
  }
  return null;
}

export type ServiceState = 'ok' | 'due-soon' | 'overdue' | 'unknown';

export interface ServiceProgress {
  /** km driven since the last service. */
  sinceService: number;
  /** Service interval (next − last); null when the next service is unknown. */
  interval: number | null;
  /** km until the next service; negative when overdue. */
  dueIn: number | null;
  /** 0–1 share of the interval used, clamped; null when unknown. */
  ratio: number | null;
  state: ServiceState;
}

/** Where a reading sits between the last and next service. */
export function serviceProgress(
  currentKm: number | null,
  lastServiceKm: number | null,
  nextServiceKm: number | null,
): ServiceProgress | null {
  if (currentKm == null || lastServiceKm == null) return null;
  const sinceService = Math.max(0, currentKm - lastServiceKm);
  if (nextServiceKm == null || nextServiceKm <= lastServiceKm) {
    return { sinceService, interval: null, dueIn: null, ratio: null, state: 'unknown' };
  }
  const interval = nextServiceKm - lastServiceKm;
  const dueIn = nextServiceKm - currentKm;
  const ratio = Math.min(1, Math.max(0, sinceService / interval));
  const state: ServiceState = dueIn < 0 ? 'overdue' : dueIn <= DUE_SOON_KM ? 'due-soon' : 'ok';
  return { sinceService, interval, dueIn, ratio, state };
}
