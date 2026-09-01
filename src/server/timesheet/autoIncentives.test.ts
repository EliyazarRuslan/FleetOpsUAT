import { describe, expect, it } from 'vitest';
import { computeAutoIncentives } from './autoIncentives';
import type { TimesheetDay } from './timesheet';

/** Minimal day — only the fields computeAutoIncentives reads. */
function day(overrides: Partial<TimesheetDay>): TimesheetDay {
  return {
    date: '2026-08-03',
    weekday: 1,
    publicHoliday: null,
    start: '',
    end: '',
    timeIn: '',
    timeOut: '',
    otTimeIn: '',
    otTimeOut: '',
    jobRefs: [],
    ot15: 0,
    ot20: 0,
    workSaturday: 0,
    totalLessMeal: 0,
    totalNet: 0,
    lessStandbyHours: 0,
    standby: false,
    otCapped: false,
    tripsAmount: 0,
    tripsOverridden: false,
    attachOutAmount: 0,
    limoAmount: 0,
    allowanceTotal: 0,
    detailingJobs: 0,
    breakdownJobs: 0,
    detailCount: 0,
    recoveryFormJobs: 0,
    recoveryFormDetails: 0,
    declaredOtHours: 0,
    otReasons: [],
    remarks: null,
    incentiveDeduction: 0,
    deductionRemarks: null,
    hasAdjustment: false,
    ...overrides,
  };
}

const NO_TRIPS = { detailing: 0, recovery: 0 };

describe('computeAutoIncentives', () => {
  it('Detailing $2 = $2 × the month’s total No. of Detailing, per category', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 1, detailingJobs: 2, detailCount: 2 }),
        day({ weekday: 2, detailingJobs: 1, detailCount: 1 }),
      ],
      NO_TRIPS,
    );
    expect(out.detailing.detailingAmount).toBe(6);
    expect(out.recovery.detailingAmount).toBe(0);
  });

  it('$10 Daily WD — once per weekday with at least one job in the category', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 1, detailingJobs: 3 }), // Mon, 3 detailing jobs → one $10 (detailing)
        day({ weekday: 2, breakdownJobs: 1 }), // Tue via breakdown report → recovery table
        day({ weekday: 3 }), // Wed, no work → nothing
        day({ weekday: 6, detailingJobs: 1 }), // Sat → not a WD
        day({ weekday: 7, detailingJobs: 1 }), // Sun → not a WD
      ],
      NO_TRIPS,
    );
    expect(out.detailing.dailyWdAmount).toBe(10);
    expect(out.recovery.dailyWdAmount).toBe(10);
  });

  it('$20 Saturday — per Saturday actually worked in the category', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 6, detailingJobs: 1 }),
        day({ weekday: 6, breakdownJobs: 2 }),
        day({ weekday: 6 }), // idle Saturday → nothing
        day({ weekday: 1, detailingJobs: 1 }),
      ],
      NO_TRIPS,
    );
    expect(out.detailing.saturdayAmount).toBe(20);
    expect(out.recovery.saturdayAmount).toBe(20);
  });

  it('KPI $50 only from 90 jobs in the category', () => {
    const at89 = computeAutoIncentives(
      [day({ weekday: 1, detailingJobs: 89, breakdownJobs: 90 })],
      NO_TRIPS,
    );
    expect(at89.detailing.kpiAmount).toBe(0);
    expect(at89.recovery.kpiAmount).toBe(50);
    const at90 = computeAutoIncentives([day({ weekday: 1, detailingJobs: 90 })], NO_TRIPS);
    expect(at90.detailing.kpiAmount).toBe(50);
    expect(at90.recovery.kpiAmount).toBe(0);
  });

  it('recovery-form jobs on the detailing stream (CRSR refs) move to the RECOVERY table', () => {
    const out = computeAutoIncentives(
      [
        // 3 detailing-stream reports, 1 of them a CRSR recovery form with 2 details.
        day({ weekday: 1, detailingJobs: 3, detailCount: 5, recoveryFormJobs: 1, recoveryFormDetails: 2 }),
      ],
      NO_TRIPS,
    );
    expect(out.detailing.detailingAmount).toBe(6); // (5-2) × $2
    expect(out.recovery.detailingAmount).toBe(4); // 2 × $2
    expect(out.detailing.dailyWdAmount).toBe(10);
    expect(out.recovery.dailyWdAmount).toBe(10);
  });

  it('passes the OT-trip claim totals through per category', () => {
    const out = computeAutoIncentives([], { detailing: 37, recovery: 25 });
    expect(out.detailing.otTripAmount).toBe(37);
    expect(out.recovery.otTripAmount).toBe(25);
  });
});
