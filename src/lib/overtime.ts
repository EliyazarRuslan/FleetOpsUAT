/**
 * Overtime capture — shared by the mobile Detailing/Recoveries form and the
 * Recovery/SRT breakdown report form, and by the routes that persist them.
 *
 * Times are the plain "HH:mm" strings an `<input type="time">` yields. Hours
 * are DERIVED from the pair (never typed, never trusted off the wire) so the
 * device display and the stored column can't disagree.
 *
 * The whole block is optional: an empty block means no overtime was claimed.
 * Half a pair is not — see {@link overtimePairIncomplete}.
 */

/** 24-hour "HH:mm" — the only shape `<input type="time">` produces. */
export const CLOCK_PATTERN = '^([01][0-9]|2[0-3]):([0-5][0-9])$';

const CLOCK_RE = new RegExp(CLOCK_PATTERN);

/** Free-text reason, capped to the overtime_reason column width. */
export const OVERTIME_REASON_MAX = 200;

/** Shown inline on the form and returned by the API for a half-filled pair. */
export const OVERTIME_PAIR_MESSAGE =
  'Enter both the overtime start and end time, or clear them both.';

/** Minutes since midnight, or null when the value isn't a valid HH:mm clock. */
export function clockToMinutes(value: string): number | null {
  const match = CLOCK_RE.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Overtime duration in hours, rounded to one decimal. An end time BEFORE the
 * start ran past midnight (22:00 → 01:15 = 3.3h), so a day is added. Returns
 * null unless both times are valid clocks.
 */
export function calcOvertimeHours(start: string, end: string): number | null {
  const from = clockToMinutes(start);
  const to = clockToMinutes(end);
  if (from == null || to == null) return null;
  const minutes = to < from ? to + 24 * 60 - from : to - from;
  return Math.round((minutes / 60) * 10) / 10;
}

/** One-decimal display string for the read-only No of Hours field. */
export function formatOvertimeHours(hours: number | null): string {
  return hours == null ? '' : hours.toFixed(1);
}

/** True when exactly one of the two times is filled — blocks submit. */
export function overtimePairIncomplete(start: string, end: string): boolean {
  return (start.trim() !== '') !== (end.trim() !== '');
}

/** Refinement predicate: the pair is either both-filled or both-empty. */
export function hasCompleteOvertimePair(value: {
  overtimeStart?: string | null;
  overtimeEnd?: string | null;
}): boolean {
  return !overtimePairIncomplete(value.overtimeStart ?? '', value.overtimeEnd ?? '');
}

/** The four persisted overtime columns, keyed as the Prisma model fields. */
export interface OvertimeColumns {
  overtimeStart: string | null;
  overtimeEnd: string | null;
  overtimeHours: number | null;
  overtimeReason: string | null;
}

/**
 * Build the columns to persist from a submitted payload, deriving the hours.
 * Returns null when nothing at all was declared — callers then omit the
 * columns entirely (they only exist after the add-overtime-columns migration).
 */
export function toOvertimeColumns(input: {
  overtimeStart?: string | null;
  overtimeEnd?: string | null;
  overtimeReason?: string | null;
}): OvertimeColumns | null {
  const start = (input.overtimeStart ?? '').trim();
  const end = (input.overtimeEnd ?? '').trim();
  const reason = (input.overtimeReason ?? '').trim();
  if (!start && !end && !reason) return null;
  return {
    overtimeStart: start || null,
    overtimeEnd: end || null,
    overtimeHours: calcOvertimeHours(start, end),
    overtimeReason: reason || null,
  };
}
