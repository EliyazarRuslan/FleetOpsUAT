import { describe, expect, it } from 'vitest';
import { projectMonthEnd, qualifiesDailyWd, qualifiesSaturday, receiptTotals } from './rules';
import type { LedgerLine } from './types';

const ded = (amount: number) => ({ id: 1, date: '2026-09-03', targetKind: 'JOB' as const, targetRef: 'r1', amount, remarks: 'spoiled', byName: 'CCE', at: '' });
const job = (amount: number, deductions = [] as ReturnType<typeof ded>[]): LedgerLine => ({
  kind: 'JOB', id: 'r1', category: 'DETAILING', jobRef: 'CRSVC00194', vehicleNumber: null, startTime: null, otStart: null, otEnd: null,
  numDetails: 1, majorClaimAmount: 0, detailAmount: amount, tripAllowance: 2, amount, deductions,
});

describe('daily incentive rules', () => {
  it('Daily WD needs a weekday and ≥1 ASSIGNED job, not a submission', () => {
    expect(qualifiesDailyWd(1, 1)).toBe(true);
    expect(qualifiesDailyWd(5, 3)).toBe(true);
    expect(qualifiesDailyWd(3, 0)).toBe(false);
    expect(qualifiesDailyWd(6, 2)).toBe(false);
    expect(qualifiesDailyWd(7, 2)).toBe(false);
  });
  it('Saturday follows the same assignment rule', () => {
    expect(qualifiesSaturday(6, 1)).toBe(true);
    expect(qualifiesSaturday(6, 0)).toBe(false);
    expect(qualifiesSaturday(5, 1)).toBe(false);
  });
});

describe('receiptTotals', () => {
  it('nets line deductions and the legacy day deduction, never below zero', () => {
    const lines = [job(2, [ded(1)]), job(2), { kind: 'DAILY_WD', id: 'DAILY_WD:DETAILING', category: 'DETAILING', amount: 10, evidence: { jobRefs: ['CRSVC00194'], note: '1 job assigned' }, deductions: [ded(5)] } as LedgerLine];
    expect(receiptTotals(lines, 0)).toEqual({ gross: 14, deductions: 6, net: 8 });
    expect(receiptTotals(lines, 3)).toEqual({ gross: 14, deductions: 9, net: 5 });
    expect(receiptTotals(lines, 100).net).toBe(0);
  });
});

describe('projectMonthEnd', () => {
  it('adds planned duty and the running job average', () => {
    expect(projectMonthEnd({ monthToDate: 300, futureRosterDuty: 90, workedDays: 3, jobEarningsToDate: 60, remainingWorkingDays: 10 })).toBe(590);
    expect(projectMonthEnd({ monthToDate: 0, futureRosterDuty: 0, workedDays: 0, jobEarningsToDate: 0, remainingWorkingDays: 10 })).toBe(0);
  });
});
