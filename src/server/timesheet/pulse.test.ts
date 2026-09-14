import { describe, expect, it } from 'vitest';
import type { AutoAmounts } from '@/lib/earningsLedger/types';
import { buildPulse, dayJobIncentives, dayNet, futureRosterDuty, previousMonthOf } from './pulse';
import type { TimesheetDay } from './timesheet';

function day(date: string, over: Partial<TimesheetDay> = {}): TimesheetDay {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return {
    date, weekday: dow === 0 ? 7 : dow, publicHoliday: null, start: '', end: '', timeIn: '', timeOut: '',
    otTimeIn: '', otTimeOut: '', jobRefs: [], ot15: 0, ot20: 0, workSaturday: 0, totalLessMeal: 0, totalNet: 0,
    lessStandbyHours: 0, standby: false, otCapped: false, tripsAmount: 0, tripsOverridden: false,
    attachOutAmount: 0, limoAmount: 0, allowanceTotal: 0, detailingJobs: 0, breakdownJobs: 0, detailCount: 0,
    recoveryFormJobs: 0, recoveryFormDetails: 0, outsourceJobs: 0, replacementJobs: 0, declaredOtHours: 0, otReasons: [], remarks: null,
    incentiveDeduction: 0, deductionRemarks: null, hasAdjustment: false,
    assignedJobs: 0, assignedRecoveryJobs: 0, assignedJobRefs: [], rosterSlot: null, rosterDayType: null,
    rosterDutyAmount: 0, lineDeductions: 0,
    ...over,
  };
}

const auto = (over: Partial<AutoAmounts> = {}): AutoAmounts => ({
  otTripAmount: 0, detailingAmount: 0, dailyWdAmount: 0, saturdayAmount: 0, kpiAmount: 0,
  breakdownRosterAmount: 0, outsourceTierAmount: 0, replacementTierAmount: 0, deductionsAmount: 0, ...over,
});

describe('day helpers', () => {
  it('dayJobIncentives = details×$2 + Daily WD per category (assigned), Saturday on Saturdays', () => {
    expect(dayJobIncentives(day('2026-09-04', { detailCount: 3, assignedJobs: 2, assignedRecoveryJobs: 1 }))).toBe(26); // 6 + 10 + 10
    expect(dayJobIncentives(day('2026-09-05', { assignedJobs: 1 }))).toBe(20);
    expect(dayJobIncentives(day('2026-09-06', { assignedJobs: 1 }))).toBe(0); // Sunday
  });

  it('dayNet adds roster duty and subtracts every deduction, floored at 0', () => {
    expect(dayNet(day('2026-09-04', { assignedJobs: 1, rosterDutyAmount: 30, lineDeductions: 5, incentiveDeduction: 2 }))).toBe(33);
    expect(dayNet(day('2026-09-04', { lineDeductions: 50 }))).toBe(0);
  });

  it('futureRosterDuty sums only days after today', () => {
    const days = [day('2026-09-03', { rosterDutyAmount: 10 }), day('2026-09-04', { rosterDutyAmount: 20 }), day('2026-09-05', { rosterDutyAmount: 40 })];
    expect(futureRosterDuty(days, '2026-09-04')).toBe(40);
  });

  it('previousMonthOf wraps the year', () => {
    expect(previousMonthOf('2026-09')).toBe('2026-08');
    expect(previousMonthOf('2026-01')).toBe('2025-12');
  });
});

describe('buildPulse', () => {
  // Sep 2026: 1st is a Tuesday. Today = Fri 4th.
  const today = '2026-09-04';
  const days = [
    day('2026-09-01', { assignedJobs: 1, detailCount: 2 }), // 4 + 10 = 14
    day('2026-09-02', { assignedJobs: 1, rosterDutyAmount: 30, rosterSlot: 1, rosterDayType: 'WEEKDAY' }), // 10 + 30
    day('2026-09-03', { assignedJobs: 1, lineDeductions: 5 }), // 10 − 5
    day('2026-09-04'), // idle today
    day('2026-09-05', { rosterDutyAmount: 50, rosterSlot: 1, rosterDayType: 'SAT' }), // future duty
    day('2026-09-06'), // Sunday
    day('2026-09-07', { publicHoliday: 'Test PH' }),
    day('2026-09-08'),
  ];
  const split = {
    detailing: auto({ detailingAmount: 4, dailyWdAmount: 30, otTripAmount: 12, deductionsAmount: 5 }),
    recovery: auto({ breakdownRosterAmount: 80, otTripAmount: 25 }),
  };

  it('month-to-date excludes future roster duty and the projection adds it back once', () => {
    const p = buildPulse(days, split, '2026-09', 50, 100, today);
    // detailing net 41 + recovery net 105 = 146, minus future duty 50 → 96
    expect(p.monthToDate).toBe(96);
    expect(p.detailing).toBe(34); // 4 + 30 job-based incentives
    expect(p.recoveryDuty).toBe(30); // 80 − 50 future
    expect(p.otTrips).toBe(37);
    expect(p.deductions).toBe(5);
    expect(p.previousMonth).toBe(100);
    // worked days 3, job earnings to date 14 + 10 + 5 = 29 → avg 9.6667;
    // remaining working days: 5th (future Sat) + 8th (6th Sun, 7th PH excluded) = 2
    // → 96 + 50 + 9.6667 × 2 = 165.33
    expect(p.projectedMonthEnd).toBe(165.33);
    expect(p.daily.map((d) => d.net)).toEqual([14, 40, 5, 0, 0, 0, 0, 0]);
    expect(p.daily[1].slot).toBe(1);
    expect(p.daily[4].slot).toBe(1);
  });

  it('job-incentives chip includes the Outsource Jobs and Replacement Issued tiers, and chips reconcile to monthToDate', () => {
    const split2 = {
      detailing: auto({ detailingAmount: 4, dailyWdAmount: 10, otTripAmount: 5, deductionsAmount: 2 }),
      recovery: auto({ breakdownRosterAmount: 20, outsourceTierAmount: 8, replacementTierAmount: 48, otTripAmount: 3, deductionsAmount: 1 }),
    };
    const p = buildPulse([day('2026-09-01')], split2, '2026-09', 0, null, today);
    expect(p.detailing).toBe(70); // 4 + 10 (detailing job-based) + 8 + 48 (recovery tiers)
    expect(p.recoveryDuty).toBe(20);
    expect(p.otTrips).toBe(8);
    expect(p.deductions).toBe(3);
    expect(p.monthToDate).toBe(95);
    expect(p.detailing + p.otTrips + p.recoveryDuty - p.deductions).toBe(p.monthToDate);
  });

  it('a month with nothing yet projects just the planned roster duty', () => {
    const p = buildPulse([day('2026-10-01', { rosterDutyAmount: 30 })], { detailing: auto(), recovery: auto({ breakdownRosterAmount: 30 }) }, '2026-10', 30, null, today);
    expect(p.monthToDate).toBe(0);
    expect(p.projectedMonthEnd).toBe(30);
    expect(p.previousMonth).toBeNull();
  });
});
