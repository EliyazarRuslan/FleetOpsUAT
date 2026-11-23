// A marking stage's mileage and fuel, as the dashboard reading it can stand in
// for. The vehicle-condition marking records the same odometer and fuel /
// battery level the dashboard check asks for, so a vehicle marked on this
// visit is not asked for them a second time. Pure — no React.
import type { ReadingInput } from '@/lib/vehicleReadings';

/** What one marking stage holds, and when it was taken. */
export interface StageReading {
  odometerKm: number | null;
  energy: 'FUEL' | 'EV' | null;
  fuelEighths: number | null;
  batteryPct: number | null;
  /** When the marking was taken (ISO), by the phone's clock. */
  capturedAt: string | null;
}

/** A dashboard reading without its id or photo — a marking carries neither. */
export type MarkedReading = Pick<ReadingInput, 'odometer' | 'energy'> & { fuelEighths: number | null; batteryPct: number | null };

/** The phone's clock may run behind the server's, which stamps the visit start. */
const CLOCK_SLACK_MS = 15 * 60 * 1000;
/** With no visit start known: how old a marking may be and still be this visit's. */
const UNSTARTED_WINDOW_MS = 12 * 60 * 60 * 1000;

function timeOf(iso: string | null | undefined): number | null {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The reading a stage's marking gives for the visit that started at
 * `visitStartedAt`, or null when it holds none: no mileage, no fuel / battery
 * level, or taken before this visit — a job keeps one marking per stage, so an
 * earlier visit's mileage must not be filed as this one's.
 */
export function markedReading(stage: StageReading | null, visitStartedAt: string | null | undefined, nowMs: number): MarkedReading | null {
  if (!stage || stage.odometerKm == null || stage.odometerKm < 1) return null;
  const takenAt = timeOf(stage.capturedAt);
  const startedAt = timeOf(visitStartedAt);
  const earliest = startedAt != null ? startedAt - CLOCK_SLACK_MS : nowMs - UNSTARTED_WINDOW_MS;
  if (takenAt == null || takenAt < earliest) return null;
  if (stage.energy === 'FUEL' && stage.fuelEighths != null) {
    return { odometer: stage.odometerKm, energy: 'FUEL', fuelEighths: stage.fuelEighths, batteryPct: null };
  }
  if (stage.energy === 'EV' && stage.batteryPct != null) {
    return { odometer: stage.odometerKm, energy: 'EV', fuelEighths: null, batteryPct: stage.batteryPct };
  }
  return null;
}

/** Device-minted id for a reading filed from a marking (same shape as the check sheet's). */
export const newReadingId = (): string => `rd_${crypto.randomUUID()}`;
