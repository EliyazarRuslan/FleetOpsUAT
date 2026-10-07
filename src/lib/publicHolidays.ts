/** The company-wide public holiday list (fc_public_holidays) — read by
 *  breakdown-roster payouts, timesheets, detailing carry-forward and (later)
 *  limousine public-holiday pricing; maintained at Admin → Public Holidays. */

export const PUBLIC_HOLIDAYS_MODULE = 'public-holidays';
export const HOLIDAY_NAME_MAX = 100;

export interface PublicHoliday {
  id: number;
  /** YYYY-MM-DD */
  date: string;
  name: string;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "2026-08-10" → "Mon" (calendar date, no timezone shift). */
export function weekdayOf(ymd: string): string {
  return DAYS[new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)))).getUTCDay()];
}
