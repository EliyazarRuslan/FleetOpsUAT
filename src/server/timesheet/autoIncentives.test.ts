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
    declaredOtHours: 0,
    otReasons: [],
    remarks: null,
    hasAdjustment: false,
    ...overrides,
  };
}

describe('computeAutoIncentives', () => {
  it('Detailing $2 = $2 × the month’s total No. of Detailing', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 1, detailingJobs: 2, detailCount: 2 }),
        day({ weekday: 2, detailingJobs: 1, detailCount: 1 }),
      ],
      0,
    );
    expect(out.detailingAmount).toBe(6);
  });

  it('$10 Daily WD — once per weekday with at least one job, regardless of job count', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 1, detailingJobs: 3 }), // Mon, 3 jobs → one $10
        day({ weekday: 2, breakdownJobs: 1 }), // Tue via breakdown report
        day({ weekday: 3 }), // Wed, no work → nothing
        day({ weekday: 6, detailingJobs: 1 }), // Sat → not a WD
        day({ weekday: 7, detailingJobs: 1 }), // Sun → not a WD
      ],
      0,
    );
    expect(out.dailyWdAmount).toBe(20);
  });

  it('$20 Saturday — per Saturday actually worked', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 6, detailingJobs: 1 }),
        day({ weekday: 6, breakdownJobs: 2 }),
        day({ weekday: 6 }), // idle Saturday → nothing
        day({ weekday: 1, detailingJobs: 1 }),
      ],
      0,
    );
    expect(out.saturdayAmount).toBe(40);
  });

  it('KPI $50 only from 90 completed jobs in the month', () => {
    const at89 = computeAutoIncentives(
      [day({ weekday: 1, detailingJobs: 60, breakdownJobs: 29 })],
      0,
    );
    expect(at89.kpiAmount).toBe(0);
    const at90 = computeAutoIncentives(
      [day({ weekday: 1, detailingJobs: 60, breakdownJobs: 30 })],
      0,
    );
    expect(at90.kpiAmount).toBe(50);
  });

  it('passes the OT-trip claim total through unchanged', () => {
    expect(computeAutoIncentives([], 37).otTripAmount).toBe(37);
  });
});
