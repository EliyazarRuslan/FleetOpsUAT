/**
 * Pure day-level computation for the OT + incentive timesheet.
 *
 * Mirrors the payroll Excel template's live formulas EXACTLY — quirks included
 * — so the numbers shown in the web grid equal what Excel recalculates when the
 * exported workbook is opened. The template (see ./export.ts) keeps its own
 * formulas; this module only exists for on-screen display and API totals.
 *
 * Template semantics (config block rows 45–49 of the sheet):
 *   Mon–Fri shift 08:30–17:30, Sat shift 08:30–12:30, Sun/PH no shift.
 *   OT 1.5× = pre-08:30 hours (Mon–Sat) + post-17:30 (Mon–Fri) + post-08:30 (Sat).
 *     (Yes — the whole Saturday counts as OT 1.5 in this template; the 4-hour
 *      "Work Saturday" column is a separate marker, not a deduction.)
 *   OT 2.0× = all hours on Sunday.
 *   Meal deduction: only the DINNER window (start 00:00 and end ≥ 23:30)
 *     deducts 0.5h in the template's W column — the lunch flag displays but
 *     never deducts. Faithful reproduction.
 *   Standby: end ≥ 23:30 marks the day "YES".
 */

/** Minutes from midnight for an "HH:mm" clock; null when absent/malformed. */
export function clockToMin(clock: string | null | undefined): number | null {
  if (!clock) return null;
  const m = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!m) return null;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins >= 0 && mins < 1440 ? mins : null;
}

/** "HH:mm" for minutes-from-midnight; empty string for null. */
export function minToClock(min: number | null): string {
  if (min == null) return '';
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const SHIFT_START = 8 * 60 + 30; // 08:30
const WEEKDAY_END = 17 * 60 + 30; // 17:30
const SAT_END = 12 * 60 + 30; // 12:30
const STANDBY_FROM = 23 * 60 + 30; // 23:30
const LUNCH_START = 12 * 60 + 30; // 12:30
const LUNCH_END = 13 * 60 + 15; // 13:15

export interface DayInput {
  /** ISO weekday, Mon=1 … Sun=7 (the template's WEEKDAY(date,2)). */
  weekday: number;
  /** Work start, minutes from midnight; null = day off. */
  start: number | null;
  /** Work end, minutes from midnight; null = day off. */
  end: number | null;
  /** Manual "less standby" hours (template column Y). */
  lessStandbyHours: number;
}

export interface DayComputed {
  /** OT 1.5× hours (template column Q). */
  ot15: number;
  /** OT 2.0× hours (template column S). */
  ot20: number;
  /** 4 when a full Saturday morning was worked (template column N). */
  workSaturday: number;
  /** Lunch window fully inside the day (template column U). */
  lunchTaken: boolean;
  /** Dinner deduction applies (template column V). */
  dinnerTaken: boolean;
  /** Total OT hours less meal (template column W). */
  totalLessMeal: number;
  /** Total less meal and standby (template column X). */
  totalNet: number;
  /** End at/after 23:30 → standby day (template column AD). */
  standby: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Compute one day exactly as the template's row formulas do. */
export function computeDay(input: DayInput): DayComputed {
  const { weekday } = input;
  const start = input.start ?? 0;
  const end = input.end ?? 0;

  // Column F — Mon–Sat hours before 08:30 (F8=00:00, G8=08:30).
  const early =
    weekday >= 7 ? 0 : Math.max(0, Math.min(end, SHIFT_START) - start) / 60;

  // Column H — Mon–Fri hours after 17:30.
  const lateWeekday = weekday >= 6 ? 0 : Math.max(0, end - WEEKDAY_END) / 60;

  // Column J — Saturday hours after 08:30 (the whole Sat counts as OT 1.5).
  const saturday = weekday === 6 ? Math.max(0, end - SHIFT_START) / 60 : 0;

  // Column L — Sunday: cond1 (start ≤ 00:00 AND end ≥ 24:00) is unreachable
  // for same-day clocks, so the template lands on cond2: (end − start).
  const sunday = weekday === 7 ? Math.max(0, end - start) / 60 : 0;

  const ot15 = weekday < 7 ? early + lateWeekday + saturday : 0;
  const ot20 = weekday === 7 ? sunday : 0;

  const workSaturday =
    weekday === 6 && end >= SAT_END && start <= SHIFT_START ? 4 : 0;

  const worked = input.start != null && input.end != null && end > 0;
  const lunchTaken = worked && start <= LUNCH_START && end >= LUNCH_END;
  // Template dinner flag compares against an EMPTY cell (I45), which Excel
  // treats as 0 — so dinner is only "YES" when start is 00:00 and end ≥ 23:30.
  const dinnerTaken = worked && start <= 0 && end >= STANDBY_FROM;

  const gross = ot15 + ot20;
  const totalLessMeal = end === 0 ? 0 : gross - (dinnerTaken ? 0.5 : 0);
  const totalNet = totalLessMeal - input.lessStandbyHours;

  const standby = worked && end >= STANDBY_FROM;

  return {
    ot15: round2(ot15),
    ot20: round2(ot20),
    workSaturday,
    lunchTaken,
    dinnerTaken,
    totalLessMeal: round2(totalLessMeal),
    totalNet: round2(totalNet),
    standby,
  };
}

/** The template's standard shift for a weekday; null start/end = no shift. */
export function standardShift(weekday: number): { start: number | null; end: number | null } {
  if (weekday === 7) return { start: null, end: null };
  if (weekday === 6) return { start: SHIFT_START, end: SAT_END };
  return { start: SHIFT_START, end: WEEKDAY_END };
}

/**
 * Resolve a day's clock pair from what the field reports captured.
 *
 * Worked day baseline is the standard shift; a declared overtime pair extends
 * it: an OT start before shift start pulls the start earlier, an OT end after
 * shift end pushes the end later. Sundays have no shift, so the OT pair (or,
 * failing that, the report clocks) IS the day.
 *
 * A past-midnight OT end (end < start) cannot be represented by the template's
 * same-day clock columns — it is capped at 23:59 and flagged.
 */
export function resolveDayClocks(args: {
  weekday: number;
  hasActivity: boolean;
  reportStart: number | null;
  reportEnd: number | null;
  otStart: number | null;
  otEnd: number | null;
}): { start: number | null; end: number | null; otCapped: boolean } {
  const { weekday, hasActivity, reportStart, reportEnd } = args;
  const { otStart } = args;
  let { otEnd } = args;

  let otCapped = false;
  if (otStart != null && otEnd != null && otEnd < otStart) {
    otEnd = 23 * 60 + 59;
    otCapped = true;
  }

  if (!hasActivity && otStart == null) return { start: null, end: null, otCapped };

  const shift = standardShift(weekday);
  if (shift.start == null || shift.end == null) {
    // Sunday: the OT pair is the day; fall back to report clocks.
    const start = otStart ?? reportStart;
    const end = otEnd ?? reportEnd;
    if (start == null || end == null) return { start: null, end: null, otCapped };
    return { start, end: Math.max(start, end), otCapped };
  }

  const start = otStart != null && otStart < shift.start ? otStart : shift.start;
  const end = otEnd != null && otEnd > shift.end ? otEnd : shift.end;
  return { start, end, otCapped };
}
