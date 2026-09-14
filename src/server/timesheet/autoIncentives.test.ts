import { describe, expect, it } from 'vitest';
import { autoGross, autoNet, computeAutoIncentives } from './autoIncentives';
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
    outsourceJobs: 0,
    replacementJobs: 0,
    declaredOtHours: 0,
    otReasons: [],
    remarks: null,
    incentiveDeduction: 0,
    deductionRemarks: null,
    hasAdjustment: false,
    assignedJobs: 0,
    assignedRecoveryJobs: 0,
    assignedJobRefs: [],
    rosterSlot: null,
    rosterDayType: null,
    rosterDutyAmount: 0,
    lineDeductions: 0,
    ...overrides,
  };
}

const NO_TRIPS = { detailing: 0, recovery: 0 };
const extras = () => ({ recoveryRosterAmount: 0, deductions: { detailing: 0, recovery: 0 }, month: '2026-09' });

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

  it('$10 Daily WD — once per weekday with ≥1 job ASSIGNED in the category', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 1, assignedJobs: 3 }), // Mon, 3 detailing assignments → one $10 (detailing)
        day({ weekday: 2, assignedJobs: 1, assignedRecoveryJobs: 1 }), // Tue breakdown dispatch → recovery
        day({ weekday: 3 }), // Wed, nothing assigned → nothing
        day({ weekday: 6, assignedJobs: 1 }), // Sat → not a WD
        day({ weekday: 7, assignedJobs: 1 }), // Sun → not a WD
      ],
      NO_TRIPS,
    );
    expect(out.detailing.dailyWdAmount).toBe(10);
    expect(out.recovery.dailyWdAmount).toBe(10);
  });

  it('assigned-but-unsubmitted weekday pays; submitted-but-unassigned does not', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 1, assignedJobs: 1 }), // assigned, no report yet → pays
        day({ weekday: 2, detailingJobs: 2, detailCount: 2 }), // report with no assignment → no WD
      ],
      NO_TRIPS,
    );
    expect(out.detailing.dailyWdAmount).toBe(10);
    expect(out.detailing.detailingAmount).toBe(4); // submissions still drive Detailing $2
  });

  it('$20 Saturday — per Saturday with ≥1 job assigned in the category', () => {
    const out = computeAutoIncentives(
      [
        day({ weekday: 6, assignedJobs: 1 }),
        day({ weekday: 6, assignedJobs: 2, assignedRecoveryJobs: 2 }),
        day({ weekday: 6 }), // idle Saturday → nothing
        day({ weekday: 1, assignedJobs: 1 }),
      ],
      NO_TRIPS,
    );
    expect(out.detailing.saturdayAmount).toBe(20);
    expect(out.recovery.saturdayAmount).toBe(20);
  });

  it('a mixed day (detailing + recovery assignments) pays both tables once', () => {
    const out = computeAutoIncentives([day({ weekday: 4, assignedJobs: 3, assignedRecoveryJobs: 1 })], NO_TRIPS);
    expect(out.detailing.dailyWdAmount).toBe(10);
    expect(out.recovery.dailyWdAmount).toBe(10);
  });

  it('KPI $50 only from 90 submitted jobs in the category', () => {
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
  });

  it('passes the OT-trip claim totals through per category', () => {
    const out = computeAutoIncentives([], { detailing: 37, recovery: 25 });
    expect(out.detailing.otTripAmount).toBe(37);
    expect(out.recovery.otTripAmount).toBe(25);
  });

  it('roster duty lands on RECOVERY only; deductions per category', () => {
    const out = computeAutoIncentives([], NO_TRIPS, {
      recoveryRosterAmount: 180.5,
      deductions: { detailing: 5, recovery: 12.25 },
      month: '2026-09',
    });
    expect(out.recovery.breakdownRosterAmount).toBe(180.5);
    expect(out.detailing.breakdownRosterAmount).toBe(0);
    expect(out.detailing.deductionsAmount).toBe(5);
    expect(out.recovery.deductionsAmount).toBe(12.25);
  });

  it('defaults roster and deductions to 0 when no extras are given', () => {
    const out = computeAutoIncentives([], NO_TRIPS);
    expect(out.recovery.breakdownRosterAmount).toBe(0);
    expect(out.detailing.deductionsAmount).toBe(0);
  });

  it('Outsource Jobs Tier: flat $ from the month’s towing-vendor reports, RECOVERY only', () => {
    const days = [
      day({ date: '2026-09-01', breakdownJobs: 3, outsourceJobs: 2 }),
      day({ date: '2026-09-02', breakdownJobs: 1, outsourceJobs: 1 }),
    ];
    const out = computeAutoIncentives(days, NO_TRIPS, { ...extras(), month: '2026-09' });
    expect(out.recovery.outsourceTierAmount).toBe(8); // 3 jobs → ≤30 → $8
    expect(out.detailing.outsourceTierAmount).toBe(0);
  });

  it('Outsource Jobs Tier steps down as the month’s count grows', () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        day({ date: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`, outsourceJobs: 1 }),
      );
    expect(computeAutoIncentives(many(35), NO_TRIPS, { ...extras(), month: '2026-09' }).recovery.outsourceTierAmount).toBe(4);
    expect(computeAutoIncentives(many(45), NO_TRIPS, { ...extras(), month: '2026-09' }).recovery.outsourceTierAmount).toBe(2);
  });

  it('Replacement Issued Tier: flat $ from the month’s replacement_needed reports, RECOVERY only', () => {
    const days = [day({ replacementJobs: 4 }), day({ date: '2026-09-04', replacementJobs: 2 })];
    const out = computeAutoIncentives(days, NO_TRIPS, { ...extras(), month: '2026-09' });
    expect(out.recovery.replacementTierAmount).toBe(48); // 6 units → ≤60 → $48
    expect(out.detailing.replacementTierAmount).toBe(0);
  });

  it('tiers pay $0 for months before 2026-01 and when nothing was counted', () => {
    const days = [day({ outsourceJobs: 5, replacementJobs: 5 })];
    const old = computeAutoIncentives(days, NO_TRIPS, { ...extras(), month: '2025-12' });
    expect(old.recovery.outsourceTierAmount).toBe(0);
    expect(old.recovery.replacementTierAmount).toBe(0);
    const none = computeAutoIncentives([day({})], NO_TRIPS, { ...extras(), month: '2026-09' });
    expect(none.recovery.outsourceTierAmount).toBe(0);
    expect(none.recovery.replacementTierAmount).toBe(0);
  });
});

describe('autoGross / autoNet', () => {
  it('nets deductions off the gross, never below zero', () => {
    const a = {
      otTripAmount: 12, detailingAmount: 4, dailyWdAmount: 10, saturdayAmount: 0, kpiAmount: 0,
      breakdownRosterAmount: 30, outsourceTierAmount: 8, replacementTierAmount: 48, deductionsAmount: 5,
    };
    expect(autoGross(a)).toBe(112);
    expect(autoNet(a)).toBe(107);
    expect(autoNet({ ...a, deductionsAmount: 999 })).toBe(0);
  });
});
