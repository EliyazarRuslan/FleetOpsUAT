import { describe, expect, it } from 'vitest';
import {
  autoCell,
  autoGross,
  autoKeyFor,
  dayDeductionTotal,
  deductionTargetRef,
  fmtDayShort,
  groupedLines,
  lastDayOfMonth,
  lineLabel,
  lineRemaining,
  pulseDelta,
  sparklineBars,
  unattributedDeductions,
  validateDeduction,
  whyAmount,
} from './ledger.helpers';
import type { AutoAmountsView, LedgerLine, TimesheetDay } from './types';

const amounts = (over: Partial<AutoAmountsView> = {}): AutoAmountsView => ({
  otTripAmount: 37,
  detailingAmount: 12,
  dailyWdAmount: 30,
  saturdayAmount: 20,
  kpiAmount: 0,
  breakdownRosterAmount: 85,
  deductionsAmount: 0,
  ...over,
});

const day = (over: Partial<TimesheetDay>): TimesheetDay => ({
  date: '2026-09-01', weekday: 2, publicHoliday: null, start: '', end: '', timeIn: '', timeOut: '', otTimeIn: '', otTimeOut: '',
  jobRefs: [], ot15: 0, ot20: 0, totalLessMeal: 0, lessStandbyHours: 0, standby: false, otCapped: false, tripsAmount: 0,
  tripsOverridden: false, attachOutAmount: 0, limoAmount: 0, allowanceTotal: 0, detailingJobs: 0, breakdownJobs: 0,
  detailCount: 0, recoveryFormJobs: 0, recoveryFormDetails: 0, declaredOtHours: 0, otReasons: [], remarks: null,
  incentiveDeduction: 0, deductionRemarks: null, hasAdjustment: false, assignedJobs: 0, assignedRecoveryJobs: 0,
  assignedJobRefs: [], rosterSlot: null, rosterDayType: null, rosterDutyAmount: 0, lineDeductions: 0,
  ...over,
});

describe('AUTO amount mapping', () => {
  it('maps every stock label to its bucket, breakdown before detailing', () => {
    expect(autoKeyFor('Breakdown incentives')).toBe('breakdown');
    expect(autoKeyFor('Breakdown Incentive (Recovery)')).toBe('breakdown');
    expect(autoKeyFor('Breakdown Job (Office Hour)')).toBeNull();
    expect(autoKeyFor('Breakdown Job (After Office)')).toBeNull();
    expect(autoKeyFor('$12/25 OT Trip')).toBe('otTrip');
    expect(autoKeyFor('Detailing $2')).toBe('detailing');
    expect(autoKeyFor('$10 Daily WD Incentive')).toBe('dailyWd');
    expect(autoKeyFor('$20 Saturday Incentive')).toBe('saturday');
    expect(autoKeyFor('KPI Incentive $50')).toBe('kpi');
    expect(autoKeyFor('$2 Mobile Allowance')).toBeNull();
  });

  it('Breakdown incentives auto-fills from breakdownRosterAmount and zero reads as no suggestion', () => {
    expect(autoGross('Breakdown incentives', amounts())).toBe(85);
    expect(autoGross('KPI Incentive $50', amounts())).toBeNull();
    expect(autoGross('Part-Timer $14/Hr', amounts())).toBeNull();
  });

  it('nets per-kind deductions on the matching row only', () => {
    const a = amounts({ deductionsAmount: 9, deductionsByKind: { DAILY_WD: 5, JOB: 4 } });
    expect(autoCell('$10 Daily WD Incentive', a)).toEqual({ gross: 30, deduction: 5, net: 25 });
    expect(autoCell('$20 Saturday Incentive', a)).toEqual({ gross: 20, deduction: 0, net: 20 });
    expect(autoCell('$12/25 OT Trip', a)).toEqual({ gross: 37, deduction: 0, net: 37 });
  });

  it('caps a row deduction at the row gross', () => {
    const a = amounts({ deductionsByKind: { ROSTER_DUTY: 500 } });
    expect(autoCell('Breakdown incentives', a)).toEqual({ gross: 85, deduction: 85, net: 0 });
  });

  it('leaves JOB/DAY deductions — or the whole total without a split — on the footer', () => {
    const rows = ['$10 Daily WD Incentive', '$20 Saturday Incentive'];
    expect(unattributedDeductions(amounts({ deductionsAmount: 9, deductionsByKind: { DAILY_WD: 5, JOB: 4 } }), rows)).toBe(4);
    expect(unattributedDeductions(amounts({ deductionsAmount: 9 }), rows)).toBe(9);
    expect(unattributedDeductions(amounts(), rows)).toBe(0);
  });
});

describe('whyAmount evidence', () => {
  const days = [
    day({ date: '2026-09-01', weekday: 2, assignedJobs: 3, assignedRecoveryJobs: 1, assignedJobRefs: ['CRSVC1', 'CRSVC2', 'CRSR9'] }),
    day({ date: '2026-09-05', weekday: 6, assignedJobs: 1, assignedRecoveryJobs: 0, assignedJobRefs: ['CRSVC3'] }),
    day({ date: '2026-09-06', weekday: 7, assignedJobs: 2, assignedRecoveryJobs: 2 }),
    day({ date: '2026-09-07', weekday: 1, rosterSlot: 1, rosterDayType: 'WEEKDAY', rosterDutyAmount: 15, detailCount: 4, recoveryFormDetails: 1 }),
  ];

  it('Daily WD lists weekdays with assigned jobs in the table category only', () => {
    const det = whyAmount('$10 Daily WD Incentive', 'DETAILING', days);
    expect(det?.rows.map((r) => r.date)).toEqual(['2026-09-01']);
    expect(det?.rows[0]).toMatchObject({ label: '2 jobs assigned · CRSVC1, CRSVC2, CRSR9', amount: 10 });
    const rec = whyAmount('$10 Daily WD Incentive', 'RECOVERY', days);
    expect(rec?.rows.map((r) => r.date)).toEqual(['2026-09-01']);
    expect(rec?.rule).toContain('recovery job');
  });

  it('Saturday only counts weekday 6; Sunday assignments never qualify', () => {
    const rows = whyAmount('$20 Saturday Incentive', 'DETAILING', days)?.rows ?? [];
    expect(rows).toEqual([{ date: '2026-09-05', label: '1 job assigned · CRSVC3', amount: 20 }]);
  });

  it('Breakdown incentives evidence is the rostered days with slot, day type and rate', () => {
    const rows = whyAmount('Breakdown incentives', 'RECOVERY', days)?.rows ?? [];
    expect(rows).toEqual([{ date: '2026-09-07', label: 'No. 1 Main · Mon–Fri', amount: 15 }]);
  });

  it('Detailing $2 evidence excludes recovery-form details', () => {
    const rows = whyAmount('Detailing $2', 'DETAILING', days)?.rows ?? [];
    expect(rows).toEqual([{ date: '2026-09-07', label: '3 details × SGD 2', amount: 6 }]);
  });

  it('returns null for non-auto types', () => {
    expect(whyAmount('$2 Mobile Allowance', 'DETAILING', days)).toBeNull();
  });
});

describe('receipt line helpers', () => {
  const job: LedgerLine = {
    kind: 'JOB', id: 'r1', category: 'DETAILING', jobRef: 'CRSVC00194', vehicleNumber: 'SBA1234A', startTime: '09:00',
    otStart: null, otEnd: null, numDetails: 2, majorClaimAmount: 12, detailAmount: 4, tripAllowance: 2, amount: 16,
    deductions: [{ id: 1, date: '2026-09-01', targetKind: 'JOB', targetRef: 'r1', amount: 6, remarks: 'spoiled', byName: 'CCE', at: '' }],
  };
  const daily: LedgerLine = { kind: 'DAILY_WD', id: 'DAILY_WD:RECOVERY', category: 'RECOVERY', amount: 10, evidence: { jobRefs: [], note: '' }, deductions: [] };
  const duty: LedgerLine = { kind: 'ROSTER_DUTY', id: 'ROSTER_DUTY', category: 'RECOVERY', slot: 2, dayType: 'SAT', amount: 20, evidence: { jobRefs: [], note: '' }, deductions: [] };

  it('labels lines and resolves the deduction targetRef per kind', () => {
    expect(lineLabel(job)).toBe('CRSVC00194');
    expect(lineLabel(daily)).toBe('SGD 10 Daily WD incentive');
    expect(lineLabel(duty)).toBe('Breakdown roster duty · No. 2');
    expect(deductionTargetRef(job)).toBe('r1');
    expect(deductionTargetRef(daily)).toBe('RECOVERY');
    expect(deductionTargetRef(duty)).toBeNull();
  });

  it('remaining = amount − existing deductions, floored at 0', () => {
    expect(lineRemaining(job)).toBe(10);
    expect(lineRemaining(daily)).toBe(10);
  });

  it('validateDeduction rejects empty / zero / over-remaining / missing reason', () => {
    expect(validateDeduction('', 'reason', 10)).toMatch(/above 0/);
    expect(validateDeduction('0', 'reason', 10)).toMatch(/above 0/);
    expect(validateDeduction('10.01', 'reason', 10)).toMatch(/Only SGD 10\.00/);
    expect(validateDeduction('5', 'ok', 10)).toMatch(/reason/);
    expect(validateDeduction('5', 'job disputed', 10)).toBeNull();
  });

  it('groupedLines puts one header before the first visit of a multi-visit job only', () => {
    const v1: LedgerLine = { ...job, id: 'r1', jobRef: 'CRSVC00310', visitSeq: 1 };
    const other: LedgerLine = { ...job, id: 'r2', jobRef: 'CRSVC00311' };
    const v2: LedgerLine = { ...job, id: 'r3', jobRef: 'CRSVC00310', visitSeq: 2 };
    expect(groupedLines([v1, other, v2, daily])).toEqual([
      { kind: 'group', ref: 'CRSVC00310', visits: 2 },
      { kind: 'line', line: v1 },
      { kind: 'line', line: other },
      { kind: 'line', line: v2 },
      { kind: 'line', line: daily },
    ]);
    expect(groupedLines([other, daily])).toEqual([{ kind: 'line', line: other }, { kind: 'line', line: daily }]);
  });

  it('day chip sums line deductions and the legacy day deduction', () => {
    expect(dayDeductionTotal(day({ lineDeductions: 6, incentiveDeduction: 2.5 }))).toBe(8.5);
  });
});

describe('Earnings Pulse helpers', () => {
  it('sparkline scales to the best day and marks today / future', () => {
    const bars = sparklineBars(
      [
        { date: '2026-09-01', net: 20, slot: null },
        { date: '2026-09-02', net: 40, slot: 1 },
        { date: '2026-09-03', net: 0, slot: null },
      ],
      '2026-09-02',
    );
    expect(bars.map((b) => b.heightPct)).toEqual([50, 100, 0]);
    expect(bars.map((b) => b.isToday)).toEqual([false, true, false]);
    expect(bars.map((b) => b.isFuture)).toEqual([false, false, true]);
  });

  it('sparkline with no earnings yet is all zero-height, not NaN', () => {
    expect(sparklineBars([{ date: '2026-09-01', net: 0, slot: null }], '2026-09-01')[0].heightPct).toBe(0);
  });

  it('pulseDelta compares to the previous month', () => {
    expect(pulseDelta(120, 100)).toEqual({ amount: 20, pct: 20, direction: 'up' });
    expect(pulseDelta(80, 100)).toEqual({ amount: -20, pct: -20, direction: 'down' });
    expect(pulseDelta(50, 0)).toEqual({ amount: 50, pct: null, direction: 'up' });
    expect(pulseDelta(50, null)).toBeNull();
  });

  it('date helpers', () => {
    expect(lastDayOfMonth('2026-09')).toBe('2026-09-30');
    expect(lastDayOfMonth('2026-02')).toBe('2026-02-28');
    expect(fmtDayShort('2026-09-04')).toBe('4 Sep');
  });
});

describe('pulse period', () => {
  it('says "Full month" for a past month and "to date" otherwise', async () => {
    const { pulsePeriodLabel, isPastMonth } = await import('./ledger.helpers');
    expect(isPastMonth('2026-09', '2026-10-12')).toBe(true);
    expect(isPastMonth('2026-10', '2026-10-12')).toBe(false);
    expect(pulsePeriodLabel('2026-09', '2026-10-12')).toBe('Full month');
    expect(pulsePeriodLabel('2026-10', '2026-10-12')).toBe('to date');
  });
  it('drops the month-end projection once the month is over', async () => {
    const { pulseStats } = await import('./ledger.helpers');
    const pulse = { month: '2026-09', monthToDate: 10, detailing: 5, recoveryDuty: 5, otTrips: 0, deductions: 0, projectedMonthEnd: 10, previousMonth: null, daily: [] };
    const keys = (complete: boolean) => pulseStats(pulse as never, complete).map((s) => s.key);
    expect(keys(true)).not.toContain('projected');
    expect(keys(false)).toContain('projected');
  });
});
