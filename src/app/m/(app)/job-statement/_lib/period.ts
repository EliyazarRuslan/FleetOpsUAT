// Job Statement period model — plain string math on SG "YYYY-MM-DD" dates.
// Scope + anchor date derive the fetch range; rows bucket by the day the
// work was done (`workDate`), the same day key the timesheet pays on.

export type Scope = 'month' | 'week' | 'day';

export const SCOPES: { key: Scope; label: string }[] = [
  { key: 'month', label: 'Month' },
  { key: 'week', label: 'Week' },
  { key: 'day', label: 'Day' },
];

export interface Period {
  from: string;
  to: string;
}

const SG_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todaySg(now: Date = new Date()): string {
  return SG_DATE_FORMAT.format(now);
}

export function toUtcDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toIso(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function shiftDays(date: string, delta: number): string {
  const d = toUtcDate(date);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + delta)));
}

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  const dow = (toUtcDate(date).getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  return shiftDays(date, -dow);
}

function monthEnd(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m, 0)));
}

function shiftMonths(date: string, delta: number): string {
  const [y, m] = date.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m - 1 + delta, 1)));
}

/** Every date from `from` to `to` inclusive. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = shiftDays(d, 1)) days.push(d);
  return days;
}

export function periodFor(scope: Scope, anchor: string): Period {
  if (scope === 'month') return { from: `${anchor.slice(0, 7)}-01`, to: monthEnd(anchor) };
  if (scope === 'week') {
    const start = weekStart(anchor);
    return { from: start, to: shiftDays(start, 6) };
  }
  return { from: anchor, to: anchor };
}

export function shiftPeriod(scope: Scope, anchor: string, delta: number): string {
  if (scope === 'month') return shiftMonths(anchor, delta);
  if (scope === 'week') return shiftDays(weekStart(anchor), delta * 7);
  return shiftDays(anchor, delta);
}

/** True when `period` contains `day` — drives the "Today" shortcut. */
export function periodContains(period: Period, day: string): boolean {
  return period.from <= day && day <= period.to;
}

const MONTH_LABEL = new Intl.DateTimeFormat('en-SG', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const DAY_LABEL = new Intl.DateTimeFormat('en-SG', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});
const SHORT_DAY_LABEL = new Intl.DateTimeFormat('en-SG', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const DAY_HEADING = new Intl.DateTimeFormat('en-SG', {
  weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC',
});

export const shortDay = (date: string): string => SHORT_DAY_LABEL.format(toUtcDate(date));

export function periodLabel(scope: Scope, period: Period): string {
  if (scope === 'month') return MONTH_LABEL.format(toUtcDate(period.from));
  if (scope === 'week') return `${shortDay(period.from)} – ${shortDay(period.to)} ${period.to.slice(0, 4)}`;
  return DAY_LABEL.format(toUtcDate(period.from));
}

/** Heading for a day group: "Today", "Yesterday", else "Monday, 13 Oct". */
export function dayHeading(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === shiftDays(today, -1)) return 'Yesterday';
  return DAY_HEADING.format(toUtcDate(day));
}

export interface DayGroup<T> {
  day: string;
  rows: T[];
}

/**
 * Consecutive rows sharing a work day, in the order given (the API sends
 * newest work first). Rows with no day collect under '' at the end.
 */
export function groupByDay<T extends { workDate: string | null }>(rows: T[]): DayGroup<T>[] {
  const order: string[] = [];
  const byDay = new Map<string, T[]>();
  for (const row of rows) {
    const day = row.workDate ?? '';
    const bucket = byDay.get(day);
    if (bucket) bucket.push(row);
    else {
      order.push(day);
      byDay.set(day, [row]);
    }
  }
  const sorted = [...order.filter((d) => d !== ''), ...order.filter((d) => d === '')];
  return sorted.map((day) => ({ day, rows: byDay.get(day) ?? [] }));
}
