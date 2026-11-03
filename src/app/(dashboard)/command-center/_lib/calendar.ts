// Month-grid maths for the Command Center calendar view.
//
// Everything here is pure arithmetic on 'yyyy-MM' / 'yyyy-MM-dd' strings. Those
// strings are already Singapore calendar dates (todaySg(), job_date), so no
// function in this file touches an instant and there is no zone to get wrong —
// see @/lib/sgTime for the derivation rules that produce them.

import { addDaysIso, fmtIsoDayLabel } from '@/lib/sgTime';
import type { PlannerView } from './types';

/** The view a picked day opens in — the legend says "open it on the Board". */
export const CALENDAR_PICK_VIEW: PlannerView = 'kanban';

/** 'yyyy-MM', months 01–12 only. Shared by the API route and the client. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonth(month: string): boolean {
  return MONTH_PATTERN.test(month);
}

/** The 'yyyy-MM' a 'yyyy-MM-dd' belongs to. */
export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

/** First calendar day of a month, 'yyyy-MM-dd'. */
export function monthStart(month: string): string {
  return `${month}-01`;
}

export function daysInMonth(month: string): number {
  const [year, m] = month.split('-').map(Number);
  // Day 0 of the *next* month is the last day of this one.
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

/** Last calendar day of a month, 'yyyy-MM-dd'. */
export function monthEnd(month: string): string {
  return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

/** Shift a month by whole months, rolling the year. */
export function addMonths(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, m - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** "July 2026" — the month heading. */
export function fmtMonthLabel(month: string): string {
  return fmtIsoDayLabel(monthStart(month), { month: 'long', year: 'numeric' });
}

/** Mon-first weekday initials, aligned with {@link MonthCell.weekday}. */
export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface MonthCell {
  iso: string;
  /** Day of the month (1–31) — what the cell prints. */
  day: number;
  /** False for the leading/trailing days borrowed from adjacent months. */
  inMonth: boolean;
  /** Column index: 0 = Monday … 6 = Sunday. */
  weekday: number;
}

/**
 * The Mon-first grid for a month, padded with the adjacent months' days so
 * every row is a full week. Length is whole weeks (28/35/42), not a fixed 42 —
 * a short month keeps the grid tight instead of trailing an empty row.
 */
export function buildMonthGrid(month: string): MonthCell[] {
  const first = monthStart(month);
  // getUTCDay() is Sun-first; rotate to Mon-first.
  const leading = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cellCount = Math.ceil((leading + daysInMonth(month)) / 7) * 7;

  return Array.from({ length: cellCount }, (_, i) => {
    const iso = addDaysIso(first, i - leading);
    return {
      iso,
      day: Number(iso.slice(8, 10)),
      inMonth: monthOf(iso) === month,
      weekday: i % 7,
    };
  });
}

/** Saturday and Sunday, in Mon-first column terms. */
export function isWeekendColumn(weekday: number): boolean {
  return weekday >= 5;
}

/** "31 July 2026, 7 jobs, 2 still open" — the per-cell screen-reader label. */
export function dayAriaLabel(iso: string, total: number, pastOpen = 0): string {
  const date = fmtIsoDayLabel(iso, { day: 'numeric', month: 'long', year: 'numeric' });
  if (total === 0) return `${date}, no jobs`;
  const base = `${date}, ${total === 1 ? '1 job' : `${total} jobs`}`;
  return pastOpen > 0 ? `${base}, ${pastOpen} still open` : base;
}

/** One day's counts, as served by GET /api/detailing/calendar. */
export interface CalendarDay {
  date: string;
  total: number;
  bySlot: Record<string, number>;
  /** `open` (added later; absent on old payloads) = jobs still to do, see {@link countsAsOpen}. */
  statuses: { completed: number; outstanding: number; cancelled: number; open?: number };
}

/** Statuses that close a job for the "still open on a past day" flag. */
const CLOSED_STATUSES = new Set(['COMPLETED', 'CANCELLED', 'FAILED', 'READY_RETURN']);

/**
 * Is this job still work to do on its date? Finished, cancelled, failed and
 * ready-to-return jobs are not; nor are wait-listed jobs (they queue for a
 * slot, they were never booked onto that day).
 */
export function countsAsOpen(status: string | null | undefined, lane: string): boolean {
  if (lane === 'WAITLIST') return false;
  return !CLOSED_STATUSES.has(String(status ?? '').trim().toUpperCase());
}

/** Jobs still open on a day that is already past; 0 for today and later. */
export function pastOpenCount(day: CalendarDay | undefined, todayIso: string): number {
  if (!day || day.date >= todayIso) return 0;
  return day.statuses.open ?? 0;
}

/** Past open jobs across the month. */
export function pastOpenTotal(days: readonly CalendarDay[], todayIso: string): number {
  return days.reduce((sum, d) => sum + pastOpenCount(d, todayIso), 0);
}

export type SlotFill = 'empty' | 'partial' | 'full' | 'over';

/** How a lane's bar reads: empty / part-filled / at the limit / past it. */
export function slotFill(count: number, capacity: number): SlotFill {
  if (count <= 0) return 'empty';
  if (capacity <= 0 || count > capacity) return 'over';
  return count === capacity ? 'full' : 'partial';
}

/** Filled proportion of a lane's bar, 0–100 and clamped. */
export function slotFillPct(count: number, capacity: number): number {
  if (count <= 0) return 0;
  if (capacity <= 0) return 100;
  return Math.min(100, Math.round((count / capacity) * 100));
}

/**
 * A day is "full" only when EVERY capped lane is at or over its limit — i.e.
 * the CCE cannot book another timed job onto it. A day with one full lane and
 * two open ones still takes work, so it deliberately doesn't count.
 */
export function isDayFull(day: CalendarDay, capacities: Record<string, number>): boolean {
  const slots = Object.keys(capacities);
  if (slots.length === 0) return false;
  return slots.every((slot) => (day.bySlot[slot] ?? 0) >= capacities[slot]);
}

export interface MonthSummary {
  totalJobs: number;
  /** Date with the most jobs; null for a month with none. A tie keeps the
   *  first in input order, which for the date-sorted API payload is the earliest. */
  busiestDate: string | null;
  busiestTotal: number;
  daysAtCapacity: number;
}

export function summarizeMonth(
  days: CalendarDay[],
  capacities: Record<string, number>,
): MonthSummary {
  let totalJobs = 0;
  let busiestDate: string | null = null;
  let busiestTotal = 0;
  let daysAtCapacity = 0;

  for (const day of days) {
    totalJobs += day.total;
    if (day.total > busiestTotal) {
      busiestTotal = day.total;
      busiestDate = day.date;
    }
    if (isDayFull(day, capacities)) daysAtCapacity += 1;
  }

  return { totalJobs, busiestDate, busiestTotal, daysAtCapacity };
}
