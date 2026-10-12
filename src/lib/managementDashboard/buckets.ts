/**
 * Time buckets for the Management Dashboard charts — day / Monday-start ISO
 * week / calendar month.
 *
 * Every date here is a yyyy-mm-dd SGT wall-clock string. Arithmetic runs on the
 * UTC calendar (`…T00:00:00Z`) so the machine's zone can never shift a day;
 * `new Date(iso)` in local time is deliberately never used.
 */
import type { Grain } from './types';

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** Shift a yyyy-mm-dd by whole days on the UTC calendar. */
function addDays(dateIso: string, days: number): string {
  const d = utc(dateIso);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

/** Monday 00:00 of the ISO week containing `dateIso`. */
function mondayOf(dateIso: string): Date {
  const d = utc(dateIso);
  const offset = (d.getUTCDay() + 6) % 7; // Mon = 0 … Sun = 6
  d.setUTCDate(d.getUTCDate() - offset);
  return d;
}

/** ISO-8601 week key `yyyy-Www` — the year is the one owning the week's Thursday. */
function isoWeekKey(dateIso: string): string {
  const thursday = mondayOf(dateIso);
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const year = thursday.getUTCFullYear();
  const week1Monday = mondayOf(`${year}-01-04`);
  const week = Math.round((thursday.getTime() - week1Monday.getTime()) / (7 * DAY_MS)) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Monday (yyyy-mm-dd) of a `yyyy-Www` week key. */
export function weekMonday(key: string): string {
  const [year, week] = key.split('-W').map(Number);
  const week1Monday = mondayOf(`${year}-01-04`);
  week1Monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
  return iso(week1Monday);
}

/** The bucket a single date falls in, at the given grain. */
export function bucketOf(dateIso: string, grain: Grain): string {
  if (grain === 'day') return dateIso;
  if (grain === 'month') return dateIso.slice(0, 7);
  return isoWeekKey(dateIso);
}

/** Every bucket key touched by the inclusive window, oldest first, no gaps. */
export function bucketKeys(from: string, to: string, grain: Grain): string[] {
  const keys: string[] = [];
  let seen: string | null = null;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const key = bucketOf(d, grain);
    if (key !== seen) {
      keys.push(key);
      seen = key;
    }
  }
  return keys;
}

/** "4 Sep" from a yyyy-mm-dd. */
function dayLabel(dateIso: string): string {
  const d = utc(dateIso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Axis label: "4 Sep" / "31 Aug–6 Sep" (Mon–Sun, weekend included) / "Sep 26". */
export function bucketLabel(key: string, grain: Grain): string {
  if (grain === 'day') return dayLabel(key);
  if (grain === 'month') {
    const [year, month] = key.split('-').map(Number);
    return `${MONTHS[month - 1]} ${String(year).slice(2)}`;
  }
  const monday = weekMonday(key);
  return `${dayLabel(monday)}–${dayLabel(addDays(monday, 6))}`;
}
