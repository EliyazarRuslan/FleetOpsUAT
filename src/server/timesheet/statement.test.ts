import { describe, it, expect } from 'vitest';
import type { DayReceipt, LedgerDeduction, LedgerLine } from '@/lib/earningsLedger/types';
import { STATEMENT_COLUMNS, statementDateLabel, statementRows, type StatementDay } from './statement';

const days: StatementDay[] = [
  { date: '2026-09-01', weekday: 2, publicHoliday: null },
  { date: '2026-09-02', weekday: 3, publicHoliday: null },
  { date: '2026-09-05', weekday: 6, publicHoliday: null },
  { date: '2026-09-07', weekday: 1, publicHoliday: 'Test Holiday' },
];

const deduction = (over: Partial<LedgerDeduction> = {}): LedgerDeduction => ({
  id: 1,
  date: '2026-09-01',
  targetKind: 'JOB',
  targetRef: 'rep-1',
  amount: 5,
  remarks: 'Spoiled polish',
  byName: 'CCE Tan',
  at: '2026-09-02T09:15:00.000Z',
  ...over,
});

const jobLine = (over: Partial<Extract<LedgerLine, { kind: 'JOB' }>> = {}): LedgerLine => ({
  kind: 'JOB',
  id: 'rep-1',
  category: 'DETAILING',
  jobRef: 'CRSVC-1001',
  vehicleNumber: 'SBA1234A',
  startTime: '09:30',
  otStart: null,
  otEnd: null,
  numDetails: 3,
  majorClaimAmount: 12,
  detailAmount: 6,
  tripAllowance: 8,
  amount: 18,
  deductions: [],
  ...over,
});

const receipts: DayReceipt[] = [
  {
    date: '2026-09-05',
    lines: [
      {
        kind: 'SATURDAY',
        id: 'SATURDAY:DETAILING',
        category: 'DETAILING',
        amount: 20,
        evidence: { jobRefs: ['CRSVC-1010'], note: '1 job assigned by CCE' },
        deductions: [],
      },
    ],
    dayDeduction: null,
    totals: { jobs: 0, detailingJobs: 0, recoveryJobs: 0, gross: 20, deductions: 0, net: 20, tripAllowance: 0 },
  },
  {
    date: '2026-09-01',
    lines: [
      jobLine({ deductions: [deduction()] }),
      jobLine({ id: 'rep-2', category: 'RECOVERY', jobRef: 'CRSR-77', vehicleNumber: null, numDetails: 0, detailAmount: 0, majorClaimAmount: 25, amount: 25, otStart: '18:00', otEnd: '20:00' }),
      {
        kind: 'DAILY_WD',
        id: 'DAILY_WD:DETAILING',
        category: 'DETAILING',
        amount: 10,
        evidence: { jobRefs: ['CRSVC-1001', 'CRSVC-1002'], note: '2 jobs assigned by CCE' },
        deductions: [],
      },
      {
        kind: 'ROSTER_DUTY',
        id: 'ROSTER_DUTY',
        category: 'RECOVERY',
        slot: 1,
        dayType: 'WEEKDAY',
        amount: 30,
        evidence: { jobRefs: [], note: 'Main duty · Tue' },
        deductions: [deduction({ id: 2, targetKind: 'ROSTER_DUTY', targetRef: null, amount: 10, remarks: 'Late activation', byName: null })],
      },
    ],
    dayDeduction: deduction({ id: 3, targetKind: 'DAY', targetRef: null, amount: 4, remarks: 'Legacy whole-day' }),
    totals: { jobs: 2, detailingJobs: 1, recoveryJobs: 1, gross: 83, deductions: 19, net: 64, tripAllowance: 8 },
  },
];

describe('statementRows', () => {
  it('lists every line and deduction in date order with a TOTAL row', () => {
    const rows = statementRows(days, receipts);
    expect(STATEMENT_COLUMNS).toHaveLength(14);
    expect(STATEMENT_COLUMNS.indexOf('Detail reason')).toBe(STATEMENT_COLUMNS.indexOf('Change reason') + 1);

    // 4 lines + 2 deductions + 1 legacy on the 1st, 1 line on the 5th, totals.
    expect(rows).toHaveLength(9);
    expect(rows.map((r) => r.date)).toEqual([
      ...Array<string>(7).fill('Tue 01 Sep'),
      'Sat 05 Sep',
      'TOTAL',
    ]);
    expect(rows.map((r) => r.line)).toEqual([
      'Job report', 'Deduction', 'Job report', '$10 Daily WD', 'Roster duty', 'Deduction',
      'Whole-day deduction (legacy)', '$20 Saturday', '',
    ]);
  });

  it('nets each line against its own deductions and keeps Σ Net = Σ Gross − Σ Deduction', () => {
    const rows = statementRows(days, receipts);
    const [job, jobDeduction, recoveryJob, dailyWd, roster, rosterDeduction, legacy, saturday, total] = rows;

    expect(job).toMatchObject({
      category: 'DETAILING', ref: 'CRSVC-1001 · SBA1234A', gross: 18, deduction: null, net: 13,
      evidence: 'start 09:30 · major $12.00 · 3 details',
    });
    expect(jobDeduction).toMatchObject({
      ref: 'CRSVC-1001 · SBA1234A', gross: null, deduction: 5, net: null,
      reason: 'Spoiled polish · by CCE Tan · 2026-09-02', evidence: 'on Job report',
    });
    expect(recoveryJob).toMatchObject({ category: 'RECOVERY', ref: 'CRSR-77', evidence: 'start 09:30 · major $25.00 · OT 18:00–20:00', net: 25 });
    expect(dailyWd).toMatchObject({ ref: 'CRSVC-1001, CRSVC-1002', evidence: '2 jobs assigned by CCE', gross: 10, net: 10 });
    expect(roster).toMatchObject({ category: 'RECOVERY', ref: 'Main (Mon–Fri)', evidence: 'Main duty · Tue', gross: 30, net: 20 });
    expect(rosterDeduction).toMatchObject({ deduction: 10, reason: 'Late activation · 2026-09-02' });
    expect(legacy).toMatchObject({ category: 'DETAILING', deduction: 4, net: -4 });
    expect(saturday).toMatchObject({ category: 'DETAILING', gross: 20, net: 20 });

    expect(total).toMatchObject({ date: 'TOTAL', gross: 103, deduction: 19, net: 84, evidence: '8 rows' });
    expect(total.net).toBe((total.gross ?? 0) - (total.deduction ?? 0));
  });

  it('line rows carry visit, amendment, reason and remarks columns', () => {
    const amended = jobLine({
      visitSeq: 2,
      remarks: 'customer waited',
      detailReason: '3 sub jobs done',
      amendments: [
        { fromDetails: 2, toDetails: 3, by: 'Yusni', at: '2026-10-05T07:10:00.000Z', reason: 'third car', via: 'WEB' },
        { fromDetails: 1, toDetails: 2, by: 'Yusni', at: '2026-10-05T06:37:00.000Z', reason: 'second car', via: 'MOBILE' },
      ],
      deductions: [deduction()],
    });
    const receipt: DayReceipt = { ...receipts[1], lines: [amended] };
    const [row, deductionRow, legacy, total] = statementRows(days, [receipt]);
    expect(row).toMatchObject({ visit: '02', amended: '2 → 3; 1 → 2', changeReason: 'third car; second car', detailReason: '3 sub jobs done', remarks: 'customer waited' });
    for (const r of [deductionRow, legacy, total]) {
      expect(r).toMatchObject({ visit: '', amended: '', changeReason: '', detailReason: '', remarks: '' });
    }
  });

  it('plain job and incentive lines leave the amendment columns blank', () => {
    const [job, , , dailyWd] = statementRows(days, receipts);
    expect(job).toMatchObject({ visit: '', amended: '', changeReason: '', detailReason: '', remarks: '' });
    expect(dailyWd).toMatchObject({ visit: '', amended: '', changeReason: '', detailReason: '', remarks: '' });
  });

  it('produces only a zero TOTAL row when the month has no activity', () => {
    expect(statementRows(days, [])).toEqual([
      { date: 'TOTAL', line: '', category: '', ref: '', visit: '', evidence: '0 rows', gross: 0, deduction: 0, reason: '', net: 0, amended: '', changeReason: '', detailReason: '', remarks: '' },
    ]);
  });

  it('labels dates with weekday and public-holiday marker, tolerating an unknown day', () => {
    expect(statementDateLabel('2026-09-07', days[3])).toBe('Mon 07 Sep · PH');
    expect(statementDateLabel('2026-09-30', undefined)).toBe('30 Sep');
  });
});
