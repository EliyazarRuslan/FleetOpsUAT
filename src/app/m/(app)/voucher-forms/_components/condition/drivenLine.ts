import type { VoucherConditions } from './useVoucherConditions';

/** The "driven during service" line: km between two stages' odometer readings. Null until both exist. */
export function drivenLine(
  earlierKm: number | null,
  laterKm: number | null,
  label: string,
): { text: string; warn: boolean } | null {
  if (earlierKm === null || laterKm === null) return null;
  if (laterKm < earlierKm) return { text: 'Mileage is lower than at the earlier stage. Please re-check.', warn: true };
  return { text: `${label}: ${(laterKm - earlierKm).toLocaleString('en-SG')} km`, warn: false };
}

/** A stage's odometer: the unsynced phone draft beats the server copy; null when neither has one. */
export function odometerOf(data: VoucherConditions, sectionKey: string): number | null {
  return data.drafts.get(sectionKey)?.payload.odometerKm ?? data.conditions.get(sectionKey)?.condition?.odometerKm ?? null;
}
