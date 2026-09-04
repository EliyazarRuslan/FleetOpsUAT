import { DAILY_WD_RATE, SATURDAY_RATE } from './rates';
import type { IncentiveCategory, LedgerLine } from './types';

/** A weekday (Mon=1..Fri=5) qualifies for $10 when ≥1 job was ASSIGNED that day (submission not required). */
export function qualifiesDailyWd(weekday: number, assignedJobs: number): boolean {
  return weekday >= 1 && weekday <= 5 && assignedJobs > 0;
}

/** Saturday (6) qualifies for $20 on the same assignment rule. */
export function qualifiesSaturday(weekday: number, assignedJobs: number): boolean {
  return weekday === 6 && assignedJobs > 0;
}

export const DAILY_WD_AMOUNT = DAILY_WD_RATE;
export const SATURDAY_AMOUNT = SATURDAY_RATE;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Σ deductions on a set of lines (positive $). */
export function lineDeductions(lines: readonly LedgerLine[]): number {
  return round2(lines.reduce((s, l) => s + l.deductions.reduce((t, d) => t + d.amount, 0), 0));
}

/** Gross / deductions / net for a day's lines plus an optional legacy day deduction. */
export function receiptTotals(lines: readonly LedgerLine[], dayDeduction: number): { gross: number; deductions: number; net: number } {
  const gross = round2(lines.reduce((s, l) => s + l.amount, 0));
  const deductions = round2(lineDeductions(lines) + dayDeduction);
  return { gross, deductions, net: round2(Math.max(gross - deductions, 0)) };
}

/** Category of a line for the top incentive tables (roster duty is always RECOVERY). */
export function lineCategory(line: LedgerLine): IncentiveCategory {
  return line.category;
}

/**
 * Month-end projection: what is already earned, plus roster duty already
 * planned for the remaining days, plus the average net job earnings per
 * worked day × remaining working days (Mon–Sat, non-holiday).
 */
export function projectMonthEnd(args: {
  monthToDate: number;
  futureRosterDuty: number;
  workedDays: number;
  jobEarningsToDate: number;
  remainingWorkingDays: number;
}): number {
  const avg = args.workedDays > 0 ? args.jobEarningsToDate / args.workedDays : 0;
  return round2(args.monthToDate + args.futureRosterDuty + avg * args.remainingWorkingDays);
}
