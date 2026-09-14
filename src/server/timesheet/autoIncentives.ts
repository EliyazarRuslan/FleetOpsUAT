/**
 * Auto-calculated Amount $(CCR) suggestions for the Employee Monthly Time
 * Record's incentive tables — one set per category, DETAILING and RECOVERY,
 * matching the two side-by-side tables on the record sheet.
 *
 * A job counts toward RECOVERY when it is a Recovery/Breakdown job by
 * identity (CRSR job ref / BREAKDOWN slot / SRT breakdown report / BREAKDOWN
 * dispatch); everything else is DETAILING. Derived from the SAME per-day
 * aggregates the timesheet grid renders, so the incentive figures always agree
 * with the columns the CCE sees above them:
 *
 *   Detailing $2            — $2 × the month's total No. of Detailing (submitted)
 *   $10 Daily WD Incentive  — $10 per weekday (Mon–Fri) with ≥1 job ASSIGNED by
 *                             the CCE (dispatch / workshop pair), once per day
 *   $20 Saturday Incentive  — $20 per Saturday with ≥1 job assigned
 *   KPI Incentive $50       — flat $50 once the category reaches 90 jobs
 *   Breakdown incentives    — RECOVERY only: Σ roster duty allowance (+ roster
 *                             adjustments) for the month
 *   Outsource Jobs Tier     — RECOVERY only: flat $8 / $4 / $2 by the month's count of
 *                             breakdown reports with a towing vendor (≤30 / 31–40 / >40)
 *   Replacement Issued Tier — RECOVERY only: flat $48 / $42 / $36 / $32 by the month's
 *                             replacement_needed reports (≤60 / 61–65 / 66–75 / >75)
 *   Deductions              — Σ CCE deductions attached to this category's lines
 *
 * All money DECIMAL(12,2) SGD. A CCE-keyed amount always wins over these.
 * Spec: docs/superpowers/specs/2026-09-04-earnings-ledger-design.md
 */
import type { AutoAmounts, IncentiveCategory } from '@/lib/earningsLedger/types';
import { qualifiesDailyWd, qualifiesSaturday } from '@/lib/earningsLedger/rules';
import {
  DETAIL_RATE,
  DAILY_WD_RATE,
  SATURDAY_RATE,
  KPI_AMOUNT,
  KPI_JOB_TARGET,
} from '@/lib/earningsLedger/rates';
import { outsourceTierAmount, replacementTierAmount } from '@/lib/earningsLedger/tiers';
import type { TimesheetDay } from './timesheet';

export { DETAIL_RATE, DAILY_WD_RATE, SATURDAY_RATE, KPI_AMOUNT, KPI_JOB_TARGET };

/** @deprecated alias — use AutoAmounts from '@/lib/earningsLedger/types'. */
export type AutoIncentiveAmounts = AutoAmounts;

/** One set of auto amounts per incentive table. */
export interface AutoIncentiveSplit {
  detailing: AutoAmounts;
  recovery: AutoAmounts;
}

/** Month-level figures the day rows cannot carry on their own. */
export interface AutoIncentiveExtras {
  /** Σ roster duty allowance (+ roster adjustments) for the month — RECOVERY only. */
  recoveryRosterAmount: number;
  /** Σ deductions attached to each category's lines (positive $). */
  deductions: { detailing: number; recovery: number };
  /** Payroll month yyyy-mm — gates the Recovery tier incentives (effective 2026-01). */
  month: string;
}

const NO_EXTRAS: AutoIncentiveExtras = {
  recoveryRosterAmount: 0,
  deductions: { detailing: 0, recovery: 0 },
  // '' sorts before any yyyy-mm, so the default never pays a tier (callers pass the real month).
  month: '',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Submitted jobs attributed to a category for a day. Detailing-stream reports
 *  that are Recovery jobs by identity (recoveryFormJobs) move to RECOVERY,
 *  alongside the SRT breakdown-report stream. Drives Detailing $2 and KPI. */
export const catJobs = (d: TimesheetDay, cat: IncentiveCategory): number =>
  cat === 'DETAILING'
    ? Math.max(d.detailingJobs - d.recoveryFormJobs, 0)
    : d.breakdownJobs + d.recoveryFormJobs;

/** CCE-assigned jobs attributed to a category for a day — the Daily WD /
 *  Saturday qualifier (a submission is not required). */
export const catAssignedJobs = (d: TimesheetDay, cat: IncentiveCategory): number =>
  cat === 'DETAILING'
    ? Math.max(d.assignedJobs - d.assignedRecoveryJobs, 0)
    : d.assignedRecoveryJobs;

const catDetails = (d: TimesheetDay, cat: IncentiveCategory): number =>
  cat === 'DETAILING' ? Math.max(d.detailCount - d.recoveryFormDetails, 0) : d.recoveryFormDetails;

/** Does this day earn the category's $10 Daily WD line? */
export const dayEarnsDailyWd = (d: TimesheetDay, cat: IncentiveCategory): boolean =>
  qualifiesDailyWd(d.weekday, catAssignedJobs(d, cat));

/** Does this day earn the category's $20 Saturday line? */
export const dayEarnsSaturday = (d: TimesheetDay, cat: IncentiveCategory): boolean =>
  qualifiesSaturday(d.weekday, catAssignedJobs(d, cat));

function computeForCategory(
  days: TimesheetDay[],
  otTripAmount: number,
  cat: IncentiveCategory,
  extras: AutoIncentiveExtras,
): AutoAmounts {
  const detailTotal = days.reduce((s, d) => s + catDetails(d, cat), 0);
  const weekdaysWorked = days.filter((d) => dayEarnsDailyWd(d, cat)).length;
  const saturdaysWorked = days.filter((d) => dayEarnsSaturday(d, cat)).length;
  const monthJobs = days.reduce((s, d) => s + catJobs(d, cat), 0);
  const outsourceCount = days.reduce((s, d) => s + d.outsourceJobs, 0);
  const replacementCount = days.reduce((s, d) => s + d.replacementJobs, 0);
  const isRecovery = cat === 'RECOVERY';

  return {
    otTripAmount: round2(otTripAmount),
    detailingAmount: round2(detailTotal * DETAIL_RATE),
    dailyWdAmount: round2(weekdaysWorked * DAILY_WD_RATE),
    saturdayAmount: round2(saturdaysWorked * SATURDAY_RATE),
    kpiAmount: monthJobs >= KPI_JOB_TARGET ? KPI_AMOUNT : 0,
    breakdownRosterAmount: cat === 'RECOVERY' ? round2(extras.recoveryRosterAmount) : 0,
    outsourceTierAmount: isRecovery ? outsourceTierAmount(outsourceCount, extras.month) : 0,
    replacementTierAmount: isRecovery ? replacementTierAmount(replacementCount, extras.month) : 0,
    deductionsAmount: round2(cat === 'RECOVERY' ? extras.deductions.recovery : extras.deductions.detailing),
  };
}

export function computeAutoIncentives(
  days: TimesheetDay[],
  otTrips: { detailing: number; recovery: number },
  extras: AutoIncentiveExtras = NO_EXTRAS,
): AutoIncentiveSplit {
  return {
    detailing: computeForCategory(days, otTrips.detailing, 'DETAILING', extras),
    recovery: computeForCategory(days, otTrips.recovery, 'RECOVERY', extras),
  };
}

/** Gross of one auto set (everything the table would pay before deductions). */
export function autoGross(a: AutoAmounts): number {
  return round2(
    a.otTripAmount +
      a.detailingAmount +
      a.dailyWdAmount +
      a.saturdayAmount +
      a.kpiAmount +
      a.breakdownRosterAmount +
      a.outsourceTierAmount +
      a.replacementTierAmount,
  );
}

/** Net of one auto set — never below zero. */
export function autoNet(a: AutoAmounts): number {
  return round2(Math.max(autoGross(a) - a.deductionsAmount, 0));
}
