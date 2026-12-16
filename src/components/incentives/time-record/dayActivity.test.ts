import { describe, expect, it } from 'vitest';
import { dayHasActivity, visibleDays } from './dayActivity';
import { parseHideIdle } from './hideIdleDaysPref';
import { fmtDollars, pulseStats } from './ledger.helpers';
import type { EarningsPulse, TimesheetDay } from './types';

const day = (over: Partial<TimesheetDay>): TimesheetDay => ({
  date: '2026-09-01', weekday: 2, publicHoliday: null, start: '', end: '', timeIn: '', timeOut: '', otTimeIn: '', otTimeOut: '',
  jobRefs: [], ot15: 0, ot20: 0, totalLessMeal: 0, lessStandbyHours: 0, standby: false, otCapped: false, tripsAmount: 0,
  tripsOverridden: false, attachOutAmount: 0, limoAmount: 0, allowanceTotal: 0, detailingJobs: 0, breakdownJobs: 0,
  detailCount: 0, recoveryFormJobs: 0, recoveryFormDetails: 0, declaredOtHours: 0, otReasons: [], remarks: null,
  incentiveDeduction: 0, deductionRemarks: null, hasAdjustment: false, assignedJobs: 0, assignedRecoveryJobs: 0,
  assignedJobRefs: [], rosterSlot: null, rosterDayType: null, rosterDutyAmount: 0, lineDeductions: 0,
  ...over,
});

describe('dayHasActivity', () => {
  it('is false for an empty day', () => {
    expect(dayHasActivity(day({}))).toBe(false);
    expect(dayHasActivity(day({ remarks: '  ' }))).toBe(false);
  });

  it('is true for jobs, OT, remarks, roster duty or deductions', () => {
    expect(dayHasActivity(day({ detailingJobs: 1 }))).toBe(true);
    expect(dayHasActivity(day({ assignedJobs: 1 }))).toBe(true);
    expect(dayHasActivity(day({ otTimeIn: '18:00' }))).toBe(true);
    expect(dayHasActivity(day({ remarks: 'A shift' }))).toBe(true);
    expect(dayHasActivity(day({ rosterSlot: 1 }))).toBe(true);
    expect(dayHasActivity(day({ lineDeductions: 5 }))).toBe(true);
  });
});

describe('visibleDays', () => {
  const days = [day({ date: '2026-09-01' }), day({ date: '2026-09-02', detailingJobs: 1 }), day({ date: '2026-09-03' })];

  it('keeps every day when not hiding', () => {
    expect(visibleDays(days, false, null)).toHaveLength(3);
  });

  it('hides idle days but keeps the one being edited', () => {
    expect(visibleDays(days, true, null).map((d) => d.date)).toEqual(['2026-09-02']);
    expect(visibleDays(days, true, '2026-09-03').map((d) => d.date)).toEqual(['2026-09-02', '2026-09-03']);
  });
});

describe('hide-idle preference', () => {
  it('defaults on; only an explicit "0" turns it off', () => {
    expect(parseHideIdle(null)).toBe(true);
    expect(parseHideIdle('1')).toBe(true);
    expect(parseHideIdle('0')).toBe(false);
  });
});

describe('pulse stats', () => {
  it('formats money in SGD with a minus for deductions', () => {
    expect(fmtDollars(24)).toBe('SGD 24.00');
    expect(fmtDollars(5, true)).toBe('-SGD 5.00');
    expect(fmtDollars(0, true)).toBe('SGD 0.00');
  });

  it('lists net, sources and the month-end projection', () => {
    const pulse: EarningsPulse = {
      month: '2026-10', monthToDate: 24, detailing: 20, recoveryDuty: 9, otTrips: 0, deductions: 5,
      projectedMonthEnd: 60, previousMonth: null, daily: [],
    };
    const stats = pulseStats(pulse);
    expect(stats.map((s) => s.value)).toEqual(['SGD 24.00', 'SGD 20.00', 'SGD 9.00', 'SGD 0.00', '-SGD 5.00', 'SGD 60.00']);
    expect(stats[5].sub).toBe('By 31 Oct 2026');
  });
});
