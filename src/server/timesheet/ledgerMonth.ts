/**
 * One employee-month of the Earnings Ledger: the timesheet days, the OT-trip
 * claim totals and the per-category AUTO amounts (net of deductions, with the
 * Breakdown Roster duty on RECOVERY). The GET route loads the selected month
 * and — for the Pulse delta — the previous one through this same path.
 */
import type { AutoAmounts } from '@/lib/earningsLedger/types';
import { computeAutoIncentives, autoNet } from './autoIncentives';
import type { DeductionsByKind } from './deductions';
import { getMobileClaimAmounts, getTimesheet, type MobileClaimOtTrips, type Timesheet } from './timesheet';

/** AutoAmounts plus the per-kind deduction split the AUTO rows net against. */
export type AutoAmountsWithKinds = AutoAmounts & { deductionsByKind: DeductionsByKind };

export interface LedgerMonth {
  timesheet: Timesheet;
  otTrips: MobileClaimOtTrips;
  auto: { detailing: AutoAmountsWithKinds; recovery: AutoAmountsWithKinds };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function loadLedgerMonth(mobileUserId: string, month: string): Promise<LedgerMonth | null> {
  const timesheet = await getTimesheet(mobileUserId, month);
  if (!timesheet) return null;
  const otTrips = await getMobileClaimAmounts(mobileUserId, timesheet.employee.email, month);
  const split = computeAutoIncentives(timesheet.days, otTrips, {
    recoveryRosterAmount: round2(timesheet.totals.rosterDuty + timesheet.rosterAdjustments),
    deductions: timesheet.deductionsByCategory,
    month,
  });
  const auto = {
    detailing: { ...split.detailing, deductionsByKind: timesheet.deductionsByKind.detailing },
    recovery: { ...split.recovery, deductionsByKind: timesheet.deductionsByKind.recovery },
  };
  return { timesheet, otTrips, auto };
}

/** Net the two incentive tables would pay for the month. */
export function ledgerMonthNet(m: LedgerMonth): number {
  return round2(autoNet(m.auto.detailing) + autoNet(m.auto.recovery));
}
