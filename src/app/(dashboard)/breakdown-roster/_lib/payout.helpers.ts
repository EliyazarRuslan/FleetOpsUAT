import { DAY_TYPES, ROSTER_SLOTS, type DayType, type PayoutRow, type RosterAdjustment, type RosterSlot } from '@/lib/breakdownRoster/types';
import { fmtShortDate } from './rosterGrid.helpers';

export interface PayoutTotals {
  days: Record<RosterSlot, Record<DayType, number>>;
  dutyAmount: number;
  adjustments: number;
  total: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Footer sums for the payout table. */
export function payoutTotals(rows: readonly PayoutRow[]): PayoutTotals {
  const days: Record<RosterSlot, Record<DayType, number>> = { 1: { WEEKDAY: 0, SAT: 0, SUNPH: 0 }, 2: { WEEKDAY: 0, SAT: 0, SUNPH: 0 }, 3: { WEEKDAY: 0, SAT: 0, SUNPH: 0 } };
  let dutyAmount = 0;
  let adjustments = 0;
  for (const row of rows) {
    for (const slot of ROSTER_SLOTS) for (const dt of DAY_TYPES) days[slot][dt] += row.cells[slot][dt].days;
    dutyAmount += row.dutyAmount;
    adjustments += row.adjustments;
  }
  return { days, dutyAmount: round2(dutyAmount), adjustments: round2(adjustments), total: round2(dutyAmount + adjustments) };
}

const MAX_LISTED = 6;

/** "3 dates have no roster row: Tue 1 Sep, Wed 2 Sep, Thu 3 Sep" (long lists are truncated). */
export function missingDatesMessage(dates: readonly string[]): string {
  const n = dates.length;
  const listed = dates.slice(0, MAX_LISTED).map(fmtShortDate).join(', ');
  const more = n > MAX_LISTED ? ` +${n - MAX_LISTED} more` : '';
  return `${n} date${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} no roster row: ${listed}${more}`;
}

/** Adjustments bucketed per person, insertion order preserved. */
export function groupAdjustments(list: readonly RosterAdjustment[]): Map<string, RosterAdjustment[]> {
  const out = new Map<string, RosterAdjustment[]>();
  for (const a of list) out.set(a.userId, [...(out.get(a.userId) ?? []), a]);
  return out;
}

/** Signed money input → number with 2dp, or null when not a usable amount (0 included). */
export function parseSignedAmount(raw: string): number | null {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n === 0) return null;
  return round2(n);
}

export interface AdjustmentForm {
  userId: string;
  amount: string;
  reason: string;
}

/** Validation for the "+ Adjustment" dialog; null = submittable. */
export function adjustmentFormError(form: AdjustmentForm): string | null {
  if (!form.userId) return 'Pick who the adjustment is for.';
  if (parseSignedAmount(form.amount) === null) return 'Enter a non-zero amount (negative to deduct).';
  const reason = form.reason.trim();
  if (reason.length < 3) return 'Give a reason (at least 3 characters).';
  if (reason.length > 300) return 'Reason is too long (300 characters max).';
  return null;
}

/** "+SGD 20.00" / "-SGD 15.00" for signed adjustments. */
export function fmtSigned(amount: number, fmt: (n: number) => string): string {
  if (Math.abs(amount) < 0.005) return fmt(0);
  return amount > 0 ? `+${fmt(amount)}` : fmt(amount);
}

const DAY_MS = 86_400_000;
const utcDay = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

export interface PayoutProjection {
  /** Some rostered days have not been worked yet, so the figures are a forecast. */
  projected: boolean;
  /** Days from today (inclusive) to the end of the window. */
  futureDays: number;
}

/** Whether a payout window still has days to come (today counts — its duty is not done). Dates are SGT yyyy-mm-dd. */
export function payoutProjection(from: string, to: string, todaySgDate: string): PayoutProjection {
  const start = Math.max(utcDay(from), utcDay(todaySgDate));
  const futureDays = Math.max(0, Math.round((utcDay(to) - start) / DAY_MS) + 1);
  return { projected: futureDays > 0, futureDays };
}
