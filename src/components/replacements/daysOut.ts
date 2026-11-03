import { isIsoDateString, sgDateString, todaySg } from '@/lib/sgTime';

/**
 * "Days out" emphasis for the Replacement Pool. A count only turns red once a
 * cover has been out longer than this many days; below it the number is plain
 * text, so red always means "chase this one".
 */
export const POOL_DAYS_OUT_ALERT_DAYS = 30;

export function isDaysOutOverdue(days: number | null | undefined): boolean {
  return days != null && days > POOL_DAYS_OUT_ALERT_DAYS;
}

/** Text classes for a days-out value: danger past the threshold, neutral otherwise. */
export function poolDaysOutClass(days: number | null | undefined): string {
  return isDaysOutOverdue(days)
    ? 'font-semibold tabular-nums text-[var(--status-danger-fg)]'
    : 'tabular-nums text-neutral-600';
}

/**
 * Days out — the one rule for every replacement / availability / fleet view.
 *
 *   days out = today (Singapore) − Date Out (Singapore calendar date)
 *
 * It is always computed from Date Out, never read from a stored count (the
 * availability sheet's frozen "No of Days Out" column held values such as
 * -46266 for rows with no Date Out). The result is null — shown as "—" — when
 * there is no Date Out, the date is unparseable, before 2000 (epoch / Excel
 * day-zero leftovers) or in the future, and whenever the vehicle is Available.
 */
const DAY_MS = 86_400_000;
const BARE_ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T/;
const EARLIEST_DATE_OUT = '2000-01-01';

export interface DaysOutOptions {
  /** Current status; "Available" hides the count. */
  status?: string | null;
  /** Injectable clock for tests. */
  now?: Date;
}

function isAvailableStatus(status: string | null | undefined): boolean {
  return (status ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === 'available';
}

/** A Date Out value as a valid Singapore 'yyyy-MM-dd', or null. */
export function dateOutToSgIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : sgDateString(value);
  const text = value.trim();
  if (BARE_ISO_DATE.test(text)) return isIsoDateString(text) ? text : null;
  if (!ISO_DATETIME.test(text)) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : sgDateString(date);
}

export function computeDaysOut(
  dateOut: Date | string | null | undefined,
  { status, now = new Date() }: DaysOutOptions = {},
): number | null {
  if (isAvailableStatus(status)) return null;
  const iso = dateOutToSgIso(dateOut);
  if (!iso || iso < EARLIEST_DATE_OUT) return null;
  const days = Math.round((Date.parse(`${todaySg(now)}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / DAY_MS);
  return days < 0 ? null : days;
}

/** "12d" (or with a custom unit), or "—" when there is no meaningful count. */
export function daysOutLabel(
  dateOut: Date | string | null | undefined,
  { unit = 'd', ...opts }: DaysOutOptions & { unit?: string } = {},
): string {
  const days = computeDaysOut(dateOut, opts);
  return days == null ? '—' : `${days}${unit}`;
}
