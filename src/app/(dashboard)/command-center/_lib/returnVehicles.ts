import { sgDateString, todaySg } from '@/lib/sgTime';

/** Whole days since the job entered Ready To Return, day-granular in SGT
 *  (entry day = Day 1). Same midnight-diff approach as the Wait List badge. */
export function rtrDayNumber(iso: string | null): number | null {
  if (!iso) return null;
  const start = new Date(iso);
  if (isNaN(start.getTime())) return null;
  const startMid = new Date(`${sgDateString(start)}T00:00:00Z`).getTime();
  const todayMid = new Date(`${todaySg()}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((todayMid - startMid) / 86_400_000)) + 1;
}
