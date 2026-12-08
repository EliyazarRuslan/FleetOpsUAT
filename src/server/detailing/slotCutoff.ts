import { todaySg, sgMinutesOfDay } from '@/lib/sgTime';

// Slot cutoff enforcement (current-day only).
//   0930 slot unavailable after 11:00
//   1130 slot unavailable after 14:00
//   1330 has no cutoff — promotable all day
export const SLOT_CUTOFFS_MIN: Record<string, number> = {
  '0930': 11 * 60,
  '1130': 14 * 60,
  // 1330 deliberately absent — the last slot of the day stays promotable
  // after 14:00 (Traffic keeps filling it until the day ends).
};

/** Whether a timed slot on `jobDate` is past its cut-off right now (Singapore day and wall clock). */
export function isPastCutoff(slot: string, jobDate: string, now: Date = new Date()): boolean {
  const cutoff = SLOT_CUTOFFS_MIN[slot];
  if (cutoff == null) return false;
  // Both the day and the wall clock are Singapore's — the cutoff times above
  // are the workshop's local hours, not the server's.
  if (jobDate !== todaySg(now)) return false;
  return sgMinutesOfDay(now) >= cutoff;
}
