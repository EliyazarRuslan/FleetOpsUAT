/**
 * Auto-calculated Amount $(CCR) suggestions for the Employee Monthly Time
 * Record's incentive table. Derived from the SAME per-day aggregates the
 * timesheet grid renders, so the incentive figures always agree with the
 * columns the CCE sees above them:
 *
 *   Detailing $2            — $2 × the month's total No. of Detailing
 *   $10 Daily WD Incentive  — $10 per weekday (Mon–Fri) with ≥1 job started,
 *                             once per day no matter how many jobs
 *   $20 Saturday Incentive  — $20 per Saturday actually worked
 *   KPI Incentive $50       — flat $50 once the month reaches 90 jobs
 *
 * All money DECIMAL(12,2) SGD. A CCE-keyed amount always wins over these.
 */
import type { TimesheetDay } from './timesheet';

export const DETAIL_RATE = 2;
export const DAILY_WD_RATE = 10;
export const SATURDAY_RATE = 20;
export const KPI_AMOUNT = 50;
export const KPI_JOB_TARGET = 90;

export interface AutoIncentiveAmounts {
  /** Sum of major-job claim amounts on the month's mobile claims ($12/25/32/40 tiers). */
  otTripAmount: number;
  /** $2 × total No. of Detailing across the month. */
  detailingAmount: number;
  /** $10 × weekdays (Mon–Fri) with at least one job. */
  dailyWdAmount: number;
  /** $20 × Saturdays with at least one job. */
  saturdayAmount: number;
  /** $50 when the month's job count reaches KPI_JOB_TARGET, else 0. */
  kpiAmount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const workedJobs = (d: TimesheetDay): number => d.detailingJobs + d.breakdownJobs;

export function computeAutoIncentives(
  days: TimesheetDay[],
  otTripAmount: number,
): AutoIncentiveAmounts {
  const detailTotal = days.reduce((s, d) => s + d.detailCount, 0);
  const weekdaysWorked = days.filter((d) => d.weekday <= 5 && workedJobs(d) > 0).length;
  const saturdaysWorked = days.filter((d) => d.weekday === 6 && workedJobs(d) > 0).length;
  const monthJobs = days.reduce((s, d) => s + workedJobs(d), 0);

  return {
    otTripAmount: round2(otTripAmount),
    detailingAmount: round2(detailTotal * DETAIL_RATE),
    dailyWdAmount: round2(weekdaysWorked * DAILY_WD_RATE),
    saturdayAmount: round2(saturdaysWorked * SATURDAY_RATE),
    kpiAmount: monthJobs >= KPI_JOB_TARGET ? KPI_AMOUNT : 0,
  };
}
