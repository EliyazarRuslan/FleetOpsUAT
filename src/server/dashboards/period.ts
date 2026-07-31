import type { DashboardPeriod } from './types';

/**
 * Shared period / date-range aggregation helpers for the Module J dashboards.
 *
 * These utilities are consumed by the dashboard API routes to build
 * `GROUP BY` time buckets and to derive default date ranges per period.
 *
 * SECURITY — SQL injection:
 *   `periodBucket(period, column)` interpolates `column` directly into a raw
 *   T-SQL fragment. The `column` argument MUST be a hardcoded, trusted SQL
 *   identifier supplied by the caller (e.g. the literal string `'created_at'`).
 *   It is NEVER to be derived from user input, query strings, request bodies,
 *   or any other untrusted source — doing so would open a SQL injection hole.
 *   All actual values (the resolved `from` / `to` dates from `dateRange`) MUST
 *   be passed to the query as parameterized inputs via `request.input(...)`,
 *   never string-concatenated into the SQL.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Earliest date we will ever clamp a range start to (guards against absurd input). */
const MIN_DATE = new Date('2000-01-01T00:00:00.000Z');

/**
 * Build a T-SQL expression that buckets `column` (a datetime) to the start of
 * its period. Drop the returned string into both the SELECT list and the
 * GROUP BY clause so they stay in sync.
 *
 *   day   → CAST(<column> AS DATE)
 *   week  → start of the (Sunday-based) week, as a DATE
 *   month → DATEFROMPARTS(YEAR(<column>), MONTH(<column>), 1)
 *
 * @param period  The bucket granularity.
 * @param column  A TRUSTED, hardcoded SQL identifier. NEVER user input.
 * @returns Raw T-SQL expression (no surrounding whitespace).
 */
export function periodBucket(period: DashboardPeriod, column: string): string {
  switch (period) {
    case 'day':
      return `CAST(${column} AS DATE)`;
    case 'week':
      // Normalise to the start of the week (Sunday). DATEPART(weekday, x) is
      // 1..7 with the week-start governed by DATEFIRST; subtracting
      // (weekday - 1) days from the date floor lands on that week's start day.
      return `DATEADD(day, -(DATEPART(weekday, ${column}) - 1), CAST(${column} AS DATE))`;
    case 'month':
      return `DATEFROMPARTS(YEAR(${column}), MONTH(${column}), 1)`;
    default: {
      // Exhaustiveness guard — unreachable for a valid DashboardPeriod.
      const exhaustive: never = period;
      throw new Error(`Unsupported dashboard period: ${String(exhaustive)}`);
    }
  }
}

/** Number of days a default range spans back from `to`, keyed by period. */
const DEFAULT_SPAN_DAYS: Record<DashboardPeriod, number> = {
  day: 30, // last 30 days
  week: 12 * 7, // last 12 weeks
  month: 365, // ~last 12 months (refined to a calendar offset below)
};

/**
 * Resolve a concrete `{ from, to }` date window for a dashboard query.
 *
 * - `to` defaults to "now" when absent or invalid.
 * - `from` defaults relative to the period when absent or invalid:
 *     day   → 30 days before `to`
 *     week  → 12 weeks before `to`
 *     month → 12 months before `to` (calendar months)
 * - The resolved range is clamped to sane bounds: `from` is never before
 *   MIN_DATE, `to` is never in the future, and `from` is never after `to`.
 *
 * The returned Date objects are intended to be passed to the query as
 * parameterized inputs (e.g. `sql.DateTime2`), not concatenated into SQL.
 */
export function dateRange(
  from?: string,
  to?: string,
  period: DashboardPeriod = 'day',
): { from: Date; to: Date } {
  const now = new Date();

  const parsedTo = parseIso(to);
  let resolvedTo = parsedTo ?? now;
  // Never allow `to` to drift into the future.
  if (resolvedTo.getTime() > now.getTime()) {
    resolvedTo = now;
  }

  const parsedFrom = parseIso(from);
  let resolvedFrom = parsedFrom ?? defaultFrom(resolvedTo, period);

  // Clamp lower bound.
  if (resolvedFrom.getTime() < MIN_DATE.getTime()) {
    resolvedFrom = new Date(MIN_DATE.getTime());
  }

  // Guarantee a non-inverted range; fall back to the period default.
  if (resolvedFrom.getTime() > resolvedTo.getTime()) {
    resolvedFrom = defaultFrom(resolvedTo, period);
    if (resolvedFrom.getTime() < MIN_DATE.getTime()) {
      resolvedFrom = new Date(MIN_DATE.getTime());
    }
  }

  return { from: resolvedFrom, to: resolvedTo };
}

/** Parse an ISO date string, returning null for missing/invalid values. */
function parseIso(value?: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Compute the default range start for a period, measured back from `to`. */
function defaultFrom(to: Date, period: DashboardPeriod): Date {
  if (period === 'month') {
    // Calendar-month offset (12 months back, first of that month).
    return new Date(
      Date.UTC(to.getUTCFullYear() - 1, to.getUTCMonth(), 1, 0, 0, 0, 0),
    );
  }
  return new Date(to.getTime() - DEFAULT_SPAN_DAYS[period] * DAY_MS);
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Render a compact chart-axis label for a bucket start date.
 *
 *   day   → '12 Jun'   (day + short month)
 *   week  → 'W23'      (ISO week number)
 *   month → 'Jun'      (short month; '25 short year would be added by caller if needed)
 */
export function formatBucketLabel(date: Date, period: DashboardPeriod): string {
  // `date` is a bucket start from `CAST(... AS DATE)`, which the driver hands
  // back as UTC midnight — so the calendar day is read in UTC. Reading local
  // components would shift the label a day on any non-UTC host.
  switch (period) {
    case 'day':
      return `${date.getUTCDate()} ${SHORT_MONTHS[date.getUTCMonth()]}`;
    case 'week':
      return `W${isoWeekNumber(date)}`;
    case 'month':
      return SHORT_MONTHS[date.getUTCMonth()];
    default: {
      const exhaustive: never = period;
      throw new Error(`Unsupported dashboard period: ${String(exhaustive)}`);
    }
  }
}

/** ISO-8601 week number (1..53) for a given date. */
function isoWeekNumber(date: Date): number {
  // Work in UTC to avoid DST/timezone drift — including on the way in, since
  // the bucket start is already a UTC-midnight calendar date.
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  // ISO weekday: Monday=1 .. Sunday=7.
  const dayNum = target.getUTCDay() === 0 ? 7 : target.getUTCDay();
  // Shift to the Thursday of the current week (ISO weeks are Thursday-anchored).
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}
