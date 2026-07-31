/**
 * Singapore-time date helpers.
 *
 * FleetOps is a Singapore operation: every calendar date an operator files
 * against — job_date, snapshot_date, document-number stamps — is an
 * Asia/Singapore date. The server may run in UTC, where a date string derived
 * from `new Date().toISOString()` is the *previous* day until 08:00 SGT.
 * `toISOString()` is UTC even in a Singapore browser, so that derivation is
 * wrong on the client too, not just on the server.
 *
 * Rule: never derive a date string from an instant without naming the zone.
 *
 * Storage formats are unchanged by this module — dates stay 'yyyy-MM-dd' and
 * timestamps stay ISO. These helpers cover derivation and display only.
 */

export const SG_TIME_ZONE = 'Asia/Singapore';

/**
 * Singapore has been a fixed UTC+08:00 with no DST since 1982, so a literal
 * offset is exact here and keeps the day-boundary maths readable.
 */
const SG_UTC_OFFSET = '+08:00';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Formatters are hoisted — Intl construction is the expensive part, and these
// run per row in the planner and timeline lists.
const DATE_ONLY = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const DATE_TIME = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const TIME_ONLY = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Coerce loose input to a valid Date, or null. */
function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** True for a well-formed 'yyyy-MM-dd' calendar date. */
export function isIsoDateString(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * The Singapore calendar date of an instant, as 'yyyy-MM-dd'.
 * en-CA renders exactly that shape, which is why it is the locale here.
 */
export function sgDateString(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: SG_TIME_ZONE });
}

/** Today's Singapore calendar date as 'yyyy-MM-dd'. */
export function todaySg(now: Date = new Date()): string {
  return sgDateString(now);
}

/** The Singapore month of an instant, as 'yyyy-MM'. */
export function monthSg(date: Date = new Date()): string {
  return sgDateString(date).slice(0, 7);
}

/** Shift a 'yyyy-MM-dd' by whole days, staying on the calendar grid. */
export function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Minutes since Singapore midnight for an instant — for time-of-day cutoffs,
 * which `getHours()` would read against the server's clock instead.
 */
export function sgMinutesOfDay(now: Date = new Date()): number {
  const [hours, minutes] = now
    .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: SG_TIME_ZONE })
    .split(':')
    .map(Number);
  return hours * 60 + minutes;
}

/**
 * The UTC instants bounding a Singapore calendar day, as a half-open
 * [start, end) window for timestamp range queries.
 */
export function sgDayRange(iso: string): { start: Date; end: Date } {
  const start = new Date(`${iso}T00:00:00${SG_UTC_OFFSET}`);
  return { start, end: new Date(`${addDaysIso(iso, 1)}T00:00:00${SG_UTC_OFFSET}`) };
}

/**
 * Resolve a user-supplied `?date=` parameter to a Singapore calendar date,
 * falling back to today when absent or unparseable.
 */
export function resolveSgDateParam(value: string | null | undefined, now: Date = new Date()): string {
  if (!value) return todaySg(now);
  if (isIsoDateString(value)) return value;
  const parsed = toDate(value);
  return parsed ? sgDateString(parsed) : todaySg(now);
}

/** "30 Jul 2026" — an instant rendered as its Singapore date. */
export function fmtSgDate(value: Date | string | null | undefined): string {
  const date = toDate(value);
  return date ? DATE_ONLY.format(date) : '';
}

/** "30 Jul, 06:18" — an instant rendered as its Singapore date and time. */
export function fmtSgDateTime(value: Date | string | null | undefined): string {
  const date = toDate(value);
  return date ? DATE_TIME.format(date) : '';
}

/** "06:18" — an instant rendered as its Singapore wall-clock time. */
export function fmtSgTime(value: Date | string | null | undefined): string {
  const date = toDate(value);
  return date ? TIME_ONLY.format(date) : '';
}

/**
 * "2026-07-30T06:18" — an instant as a Singapore-local timestamp.
 *
 * Deliberately the same shape as a truncated ISO string, because that is what
 * the export sheets have always emitted; only the zone changes, so anything
 * downstream that parses the column keeps working.
 */
export function sgTimestampMinute(value: Date | string | null | undefined): string {
  const date = toDate(value);
  return date ? `${sgDateString(date)}T${fmtSgTime(date)}` : '';
}

/**
 * "30 Jul 2026" for a date-only 'yyyy-MM-dd' string.
 *
 * Date-only strings parse as UTC midnight, so rendering them in SGT would be
 * harmless but rendering them in a western zone would shift them a day back.
 * Formatting in UTC pins the output to the date as written.
 */
export function fmtIsoDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-SG', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Long day heading for a date-only string, e.g. "Thursday, 30 July 2026".
 * Formatted in UTC for the same off-by-one reason as `fmtIsoDate`.
 */
export function fmtIsoDayLabel(
  iso: string,
  options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-SG', { ...options, timeZone: 'UTC' });
}
