/**
 * Earnings Pulse — the header numbers above the two incentive tables:
 * month-to-date net, the four chips, a month-end projection and one net figure
 * per day for the sparkline. Pure: everything comes from the timesheet days
 * and the per-category AUTO amounts already computed for the sheet.
 *
 * Month-to-date excludes roster duty planned AFTER today (it is still inside
 * `breakdownRosterAmount`, which prices the whole month like the roster payout
 * report); the projection adds that future duty back once.
 * All money DECIMAL(12,2) SGD.
 */
import type { AutoAmounts, EarningsPulse } from '@/lib/earningsLedger/types';
import { projectMonthEnd } from '@/lib/earningsLedger/rules';
import { DAILY_WD_RATE, DETAIL_RATE, SATURDAY_RATE } from '@/lib/earningsLedger/rates';
import { todaySg } from '@/lib/sgTime';
import { autoNet, dayEarnsDailyWd, dayEarnsSaturday, type AutoIncentiveSplit } from './autoIncentives';
import type { TimesheetDay } from './timesheet';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Job-based incentives a day earns before deductions (no OT trips — those are month-level claims). */
export function dayJobIncentives(d: TimesheetDay): number {
  const daily =
    (dayEarnsDailyWd(d, 'DETAILING') ? DAILY_WD_RATE : 0) +
    (dayEarnsDailyWd(d, 'RECOVERY') ? DAILY_WD_RATE : 0) +
    (dayEarnsSaturday(d, 'DETAILING') ? SATURDAY_RATE : 0) +
    (dayEarnsSaturday(d, 'RECOVERY') ? SATURDAY_RATE : 0);
  return round2(d.detailCount * DETAIL_RATE + daily);
}

/** Day net: job incentives + roster duty − every deduction on the day, floored at 0. */
export function dayNet(d: TimesheetDay): number {
  return round2(Math.max(dayJobIncentives(d) + d.rosterDutyAmount - d.lineDeductions - d.incentiveDeduction, 0));
}

/** Roster duty on days after `today` — planned but not yet worked. */
export function futureRosterDuty(days: readonly TimesheetDay[], today: string = todaySg()): number {
  return round2(days.filter((d) => d.date > today).reduce((s, d) => s + d.rosterDutyAmount, 0));
}

/** Everything the "job incentives" chip covers: per-job/day rates plus the two
 *  RECOVERY-only monthly tiers (0 for DETAILING) — everything in autoGross
 *  except OT trips and Breakdown Roster duty, which get their own chips. */
const jobIncentives = (a: AutoAmounts) =>
  a.detailingAmount + a.dailyWdAmount + a.saturdayAmount + a.kpiAmount + a.outsourceTierAmount + a.replacementTierAmount;

/** Previous yyyy-mm of a yyyy-mm month. */
export function previousMonthOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function buildPulse(
  days: readonly TimesheetDay[],
  auto: AutoIncentiveSplit,
  month: string,
  rosterFuture: number,
  previousMonthNet: number | null,
  today: string = todaySg(),
): EarningsPulse {
  const past = days.filter((d) => d.date <= today);
  const monthToDate = round2(Math.max(autoNet(auto.detailing) + autoNet(auto.recovery) - rosterFuture, 0));
  const workedDays = past.filter((d) => d.assignedJobs + d.detailingJobs + d.breakdownJobs > 0).length;
  const jobEarningsToDate = round2(
    past.reduce((s, d) => s + Math.max(dayJobIncentives(d) - d.lineDeductions - d.incentiveDeduction, 0), 0),
  );
  const remainingWorkingDays = days.filter((d) => d.date > today && d.weekday <= 6 && !d.publicHoliday).length;

  return {
    month,
    monthToDate,
    detailing: round2(jobIncentives(auto.detailing) + jobIncentives(auto.recovery)),
    recoveryDuty: round2(Math.max(auto.recovery.breakdownRosterAmount - rosterFuture, 0)),
    otTrips: round2(auto.detailing.otTripAmount + auto.recovery.otTripAmount),
    deductions: round2(auto.detailing.deductionsAmount + auto.recovery.deductionsAmount),
    projectedMonthEnd: projectMonthEnd({
      monthToDate,
      futureRosterDuty: rosterFuture,
      workedDays,
      jobEarningsToDate,
      remainingWorkingDays,
    }),
    previousMonth: previousMonthNet,
    daily: days.map((d) => ({ date: d.date, net: d.date <= today ? dayNet(d) : 0, slot: d.rosterSlot })),
  };
}
