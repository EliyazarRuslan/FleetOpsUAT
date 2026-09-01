/**
 * Auto-calculated Amount $(CCR) suggestions for the Employee Monthly Time
 * Record's incentive tables — one set per category, DETAILING and RECOVERY,
 * matching the two side-by-side tables on the record sheet.
 *
 * A job counts toward RECOVERY when it is a Recovery/Breakdown job by
 * identity (CRSR job ref / BREAKDOWN slot / SRT breakdown report); everything
 * else is DETAILING. Derived from the SAME per-day aggregates the timesheet
 * grid renders, so the incentive figures always agree with the columns the
 * CCE sees above them:
 *
 *   Detailing $2            — $2 × the month's total No. of Detailing
 *   $10 Daily WD Incentive  — $10 per weekday (Mon–Fri) with ≥1 job started,
 *                             once per day no matter how many jobs
 *   $20 Saturday Incentive  — $20 per Saturday actually worked
 *   KPI Incentive $50       — flat $50 once the category reaches 90 jobs
 *
 * All money DECIMAL(12,2) SGD. A CCE-keyed amount always wins over these.
 */
import type { TimesheetDay, IncentiveCategory } from './timesheet';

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
  /** $50 when the category's job count reaches KPI_JOB_TARGET, else 0. */
  kpiAmount: number;
}

/** One set of auto amounts per incentive table. */
export interface AutoIncentiveSplit {
  detailing: AutoIncentiveAmounts;
  recovery: AutoIncentiveAmounts;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Jobs attributed to a category for a day. Detailing-stream reports that are
 *  Recovery jobs by identity (recoveryFormJobs) move to RECOVERY, alongside
 *  the SRT breakdown-report stream. */
const catJobs = (d: TimesheetDay, cat: IncentiveCategory): number =>
  cat === 'DETAILING'
    ? Math.max(d.detailingJobs - d.recoveryFormJobs, 0)
    : d.breakdownJobs + d.recoveryFormJobs;

const catDetails = (d: TimesheetDay, cat: IncentiveCategory): number =>
  cat === 'DETAILING' ? Math.max(d.detailCount - d.recoveryFormDetails, 0) : d.recoveryFormDetails;

function computeForCategory(
  days: TimesheetDay[],
  otTripAmount: number,
  cat: IncentiveCategory,
): AutoIncentiveAmounts {
  const detailTotal = days.reduce((s, d) => s + catDetails(d, cat), 0);
  const weekdaysWorked = days.filter((d) => d.weekday <= 5 && catJobs(d, cat) > 0).length;
  const saturdaysWorked = days.filter((d) => d.weekday === 6 && catJobs(d, cat) > 0).length;
  const monthJobs = days.reduce((s, d) => s + catJobs(d, cat), 0);

  return {
    otTripAmount: round2(otTripAmount),
    detailingAmount: round2(detailTotal * DETAIL_RATE),
    dailyWdAmount: round2(weekdaysWorked * DAILY_WD_RATE),
    saturdayAmount: round2(saturdaysWorked * SATURDAY_RATE),
    kpiAmount: monthJobs >= KPI_JOB_TARGET ? KPI_AMOUNT : 0,
  };
}

export function computeAutoIncentives(
  days: TimesheetDay[],
  otTrips: { detailing: number; recovery: number },
): AutoIncentiveSplit {
  return {
    detailing: computeForCategory(days, otTrips.detailing, 'DETAILING'),
    recovery: computeForCategory(days, otTrips.recovery, 'RECOVERY'),
  };
}
