import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { LedgerDeduction } from '@/lib/earningsLedger/types';

const m = vi.hoisted(() => ({
  getReadPool: vi.fn(),
  loadAssignedJobsByDay: vi.fn(),
  loadRosterDutyByDay: vi.fn(),
  listDeductions: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: vi.fn(),
  sql: { NVarChar: () => 'NVarChar', Date: 'Date' },
}));
vi.mock('./assignments', () => ({ loadAssignedJobsByDay: m.loadAssignedJobsByDay }));
vi.mock('./rosterDuty', () => ({ loadRosterDutyByDay: m.loadRosterDutyByDay }));
vi.mock('./deductions', () => ({ listDeductions: m.listDeductions }));

import { buildDayReceipt, getDayReceipt, sumTierCsv, type JobReport } from './daySubmissions';

const DATE = '2026-09-04'; // Friday
const SAT = '2026-09-05';

const ded = (over: Partial<LedgerDeduction>): LedgerDeduction => ({
  id: 1, date: DATE, targetKind: 'JOB', targetRef: 'r1', amount: 5, remarks: 'spoiled', byName: 'CCE', at: '2026-09-04T10:00:00.000Z',
  ...over,
});

const report = (over: Partial<JobReport>): JobReport => ({
  id: 'r1', category: 'DETAILING', jobRef: 'CRSVC-1', vehicleNumber: 'GBA1', startTime: '09:00', otStart: null, otEnd: null,
  numDetails: 2, majorClaimAmount: 12, detailAmount: 4, tripAllowance: 15, amount: 16,
  ...over,
});

const assignments = (refs: string[], recovery: string[] = []) => ({
  jobIds: new Set(refs), recoveryJobIds: new Set(recovery), jobRefs: refs, recoveryJobRefs: recovery,
});

describe('buildDayReceipt', () => {
  it('2 jobs + Daily WD + Main duty, one deduction on a job (fixture from the plan)', () => {
    const r = buildDayReceipt({
      date: DATE,
      reports: [report({}), report({ id: 'r2', jobRef: 'CRSR-9', category: 'RECOVERY', numDetails: 0, detailAmount: 0, majorClaimAmount: 25, amount: 25, tripAllowance: 0 })],
      assignments: assignments(['CRSVC-1', 'CRSR-9'], ['CRSR-9']),
      duty: { slot: 1, dayType: 'WEEKDAY', amount: 30 },
      deductions: [ded({ amount: 5 })],
      legacy: null,
    });
    const kinds = r.lines.map((l) => `${l.kind}:${l.category}`);
    expect(kinds).toEqual([
      'JOB:DETAILING', 'JOB:RECOVERY', 'DAILY_WD:DETAILING', 'DAILY_WD:RECOVERY', 'ROSTER_DUTY:RECOVERY',
    ]);
    const job = r.lines[0];
    expect(job.deductions).toHaveLength(1);
    const wd = r.lines[2];
    expect(wd.kind === 'DAILY_WD' && wd.evidence.jobRefs).toEqual(['CRSVC-1']);
    const roster = r.lines[4];
    expect(roster.kind === 'ROSTER_DUTY' && roster.slot).toBe(1);
    expect(roster.kind === 'ROSTER_DUTY' && roster.evidence.note).toBe('Main duty · Mon–Fri');
    // gross 16 + 25 + 10 + 10 + 30 = 91; net 86
    expect(r.totals).toEqual({
      jobs: 2, detailingJobs: 1, recoveryJobs: 1, gross: 91, deductions: 5, net: 86, tripAllowance: 15,
    });
    expect(r.dayDeduction).toBeNull();
  });

  it('Saturday with one assignment earns the $20 line, not Daily WD; no roster line when not rostered', () => {
    const r = buildDayReceipt({
      date: SAT, reports: [], assignments: assignments(['CRSVC-2']), duty: undefined, deductions: [], legacy: null,
    });
    expect(r.lines.map((l) => l.kind)).toEqual(['SATURDAY']);
    expect(r.totals.gross).toBe(20);
  });

  it('a submitted report without an assignment earns no Daily WD line', () => {
    const r = buildDayReceipt({ date: DATE, reports: [report({})], assignments: undefined, duty: undefined, deductions: [], legacy: null });
    expect(r.lines.map((l) => l.kind)).toEqual(['JOB']);
  });

  it('attaches DAILY_WD / SATURDAY deductions by category and ROSTER_DUTY to the roster line', () => {
    const r = buildDayReceipt({
      date: DATE, reports: [], assignments: assignments(['A', 'B'], ['B']), duty: { slot: 2, dayType: 'WEEKDAY', amount: 20 },
      deductions: [
        ded({ id: 1, targetKind: 'DAILY_WD', targetRef: 'RECOVERY', amount: 10 }),
        ded({ id: 2, targetKind: 'ROSTER_DUTY', targetRef: null, amount: 2.5 }),
      ],
      legacy: null,
    });
    const recWd = r.lines.find((l) => l.kind === 'DAILY_WD' && l.category === 'RECOVERY');
    expect(recWd?.deductions.map((d) => d.id)).toEqual([1]);
    const detWd = r.lines.find((l) => l.kind === 'DAILY_WD' && l.category === 'DETAILING');
    expect(detWd?.deductions).toEqual([]);
    expect(r.lines.find((l) => l.kind === 'ROSTER_DUTY')?.deductions.map((d) => d.id)).toEqual([2]);
    expect(r.totals.deductions).toBe(12.5);
    expect(r.totals.net).toBe(27.5);
  });

  it('keeps an orphaned deduction on a zero-amount line so it still counts', () => {
    const r = buildDayReceipt({
      date: DATE, reports: [], assignments: undefined, duty: undefined,
      deductions: [ded({ targetKind: 'JOB', targetRef: 'gone', amount: 7 })],
      legacy: null,
    });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].kind).toBe('JOB');
    expect(r.lines[0].amount).toBe(0);
    expect(r.lines[0].deductions[0].amount).toBe(7);
    expect(r.totals).toMatchObject({ gross: 0, deductions: 7, net: 0 });
  });

  it('legacy whole-day deduction surfaces as dayDeduction until a DAY row supersedes it', () => {
    const legacy = { amount: 3, remarks: 'late', at: '2026-09-04T01:00:00.000Z' };
    const withLegacy = buildDayReceipt({ date: DATE, reports: [report({})], assignments: undefined, duty: undefined, deductions: [], legacy });
    expect(withLegacy.dayDeduction).toMatchObject({ id: 0, targetKind: 'DAY', amount: 3, remarks: 'late' });
    expect(withLegacy.totals.net).toBe(13);

    const migrated = buildDayReceipt({
      date: DATE, reports: [report({})], assignments: undefined, duty: undefined,
      deductions: [ded({ id: 9, targetKind: 'DAY', targetRef: null, amount: 3, remarks: 'Migrated' })],
      legacy,
    });
    expect(migrated.dayDeduction?.id).toBe(9);
    expect(migrated.totals.deductions).toBe(3); // not 6
  });
});

describe('sumTierCsv', () => {
  it('sums tier CSVs and ignores junk', () => {
    expect(sumTierCsv('12,25')).toBe(37);
    expect(sumTierCsv('$12 / 25;x')).toBe(37);
    expect(sumTierCsv(null)).toBe(0);
  });
});

describe('getDayReceipt (mocked pool)', () => {
  const queries: string[] = [];
  beforeEach(() => {
    vi.clearAllMocks();
    queries.length = 0;
    m.getReadPool.mockResolvedValue({
      request: () => ({
        input() { return this; },
        query: (text: string) => {
          queries.push(text);
          if (text.includes('WITH chain')) {
            return Promise.resolve({ recordset: [
              { line_id: '101', id: '101', prev_id: 'r0', number_of_detail: 3, amended_by: 'yusni@gb.com', amended_via: 'MOBILE', change_reason: 'customer added a car', submitted_at: new Date('2026-09-10T07:00:00Z'), depth: 0 },
              { line_id: '101', id: 'r0', prev_id: null, number_of_detail: 1, amended_by: null, amended_via: null, change_reason: null, submitted_at: new Date('2026-09-10T06:00:00Z'), depth: 1 },
            ] });
          }
          if (text.includes('FROM fc_runner_submission_deltas')) {
            return Promise.resolve({ recordset: [
              { id: 9, report_id: '101', details_delta: 2, amount_delta: 4, reason: 'customer added a car', approval_status: 'PENDING' },
            ] });
          }
          if (text.includes('WITH live')) return Promise.resolve({ recordset: [{ old_id: 'r0', new_id: '101' }] });
          if (text.includes('FROM detailing_reports')) {
            return Promise.resolve({ recordset: [
              { id: 101, jobRef: 'CRSVC-7', vehicleNumber: 'GBB2', startTime: '08:30', timeSlot: 'AM', numDetails: 3, majorClaimTiers: '12', tripAllowance: 10, otStart: null, otEnd: null,
                visitSeq: 1, remarks: 'customer waited', detailReason: '3 sub jobs done', supersedesReportId: 'r0' },
              { id: 102, jobRef: 'CRSR-3', vehicleNumber: 'GBC3', startTime: '14:00', timeSlot: 'BREAKDOWN', numDetails: 1, majorClaimTiers: null, tripAllowance: 0, otStart: null, otEnd: null },
              { id: 103, jobRef: 'CRSVC-9', vehicleNumber: 'GBD4', startTime: null, timeSlot: 'AM', numDetails: 1, majorClaimTiers: null, tripAllowance: 2, otStart: null, otEnd: null,
                failedAt: new Date('2026-09-10T06:05:00Z'), failedBy: 'Ravi Kumar (CCR)', failureReason: 'Customer cancelled', failureReviewedAt: null, failureReviewedBy: null },
            ] });
          }
          if (text.includes('FROM breakdown_reports')) return Promise.resolve({ recordset: [] });
          if (text.includes('fc_timesheet_adjustments')) return Promise.resolve({ recordset: [] });
          return Promise.resolve({ recordset: [] });
        },
      }),
    });
    m.loadAssignedJobsByDay.mockResolvedValue(new Map([[DATE, assignments(['CRSVC-7', 'CRSR-3'], ['CRSR-3'])]]));
    m.loadRosterDutyByDay.mockResolvedValue(new Map([[DATE, { slot: 1, dayType: 'WEEKDAY', amount: 30 }]]));
    m.listDeductions.mockResolvedValue([ded({ targetRef: '101', amount: 4 })]);
  });

  it('parses both report streams, classifies CRSR/BREAKDOWN as RECOVERY and totals the day', async () => {
    const r = await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    expect(m.loadAssignedJobsByDay).toHaveBeenCalledWith('mu-1', 'ccr@gb.com', DATE, DATE);
    expect(m.listDeductions).toHaveBeenCalledWith('ccr@gb.com', DATE, DATE);
    const jobs = r.lines.filter((l) => l.kind === 'JOB');
    expect(jobs.map((l) => [l.id, l.category, l.amount])).toEqual([
      ['101', 'DETAILING', 14], // 12 + 3×2, minus the +4 delta still PENDING approval
      ['102', 'RECOVERY', 2],
      ['103', 'DETAILING', 2], // failed visit — paid unless deducted
    ]);
    expect(jobs[0].deductions[0].amount).toBe(4);
    // Only the failed visit's auto row carries the FAILED marker.
    expect(jobs[0].kind === 'JOB' && jobs[0].failure).toBeUndefined();
    expect(jobs[2].kind === 'JOB' && jobs[2].failure).toEqual({
      at: '2026-09-10T06:05:00.000Z', by: 'Ravi Kumar (CCR)', reason: 'Customer cancelled', reviewedAt: null, reviewedBy: null,
    });
    expect(r.lines.map((l) => l.kind)).toEqual(['JOB', 'JOB', 'JOB', 'DAILY_WD', 'DAILY_WD', 'ROSTER_DUTY']);
    // 14 + 2 + 2 + 10 + 10 + 30 = 68 gross, −4
    expect(r.totals).toMatchObject({ jobs: 3, detailingJobs: 2, recoveryJobs: 1, gross: 68, deductions: 4, net: 64, tripAllowance: 12 });
  });

  it('reads only effective (un-superseded) reports', async () => {
    await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const q = queries.find((t) => t.includes('FROM detailing_reports'))!;
    expect(q).toMatch(/dr\.superseded_at IS NULL/);
    expect(q).toMatch(/dr\.detail_reason AS detailReason/);
  });

  it('carries visit seq, remarks, the amendment chain and the pending delta on the line', async () => {
    const r = await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const line = r.lines.find((l) => l.kind === 'JOB' && l.id === '101')!;
    expect(line.kind === 'JOB' && line.visitSeq).toBe(1);
    expect(line.kind === 'JOB' && line.remarks).toBe('customer waited');
    expect(line.kind === 'JOB' && line.detailReason).toBe('3 sub jobs done');
    const recovery = r.lines.find((l) => l.kind === 'JOB' && l.id === '102')!;
    expect(recovery.kind === 'JOB' && recovery.detailReason).toBeNull();
    expect(line.kind === 'JOB' && line.amendments).toEqual([
      { fromDetails: 1, toDetails: 3, by: 'yusni@gb.com', at: '2026-09-10T07:00:00.000Z', reason: 'customer added a car', via: 'MOBILE' },
    ]);
    expect(line.kind === 'JOB' && line.pendingDelta).toEqual({ id: 9, detailsDelta: 2, amountDelta: 4, reason: 'customer added a car', approvalStatus: 'PENDING' });
  });

  it('a deduction targeting a superseded report follows the chain to the live line', async () => {
    m.listDeductions.mockResolvedValue([ded({ targetRef: 'r0', amount: 4 })]);
    const r = await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const line = r.lines.find((l) => l.kind === 'JOB' && l.id === '101')!;
    expect(line.deductions.map((d) => d.amount)).toEqual([4]);
    expect(r.lines.some((l) => l.kind === 'JOB' && l.id === 'r0')).toBe(false);
  });
});

describe('getDayReceipt delta netting (post-approval amendments pay only once APPROVED)', () => {
  type DeltaRow = { id: number; details_delta: number; amount_delta: number; approval_status: string; created_at?: Date };
  function poolWith(numDetails: number, deltas: DeltaRow[]) {
    return {
      request: () => ({
        input() { return this; },
        query: (text: string) => {
          if (text.includes('FROM fc_runner_submission_deltas')) {
            return Promise.resolve({ recordset: deltas.map((d) => ({ ...d, report_id: '101', reason: 'r' })) });
          }
          if (text.includes('WITH chain') || text.includes('WITH live')) return Promise.resolve({ recordset: [] });
          if (text.includes('FROM detailing_reports')) {
            return Promise.resolve({ recordset: [
              { id: 101, jobRef: 'CRSVC-7', vehicleNumber: 'GBB2', startTime: '08:30', timeSlot: 'AM', numDetails, majorClaimTiers: null, tripAllowance: 0, otStart: null, otEnd: null, visitSeq: 1, remarks: null, supersedesReportId: 'r0' },
            ] });
          }
          return Promise.resolve({ recordset: [] });
        },
      }),
    };
  }
  const line = async (numDetails: number, deltas: DeltaRow[]) => {
    m.getReadPool.mockResolvedValue(poolWith(numDetails, deltas));
    const r = await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const l = r.lines.find((x) => x.kind === 'JOB' && x.id === '101')!;
    if (l.kind !== 'JOB') throw new Error('not a JOB line');
    return l;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    m.loadAssignedJobsByDay.mockResolvedValue(new Map());
    m.loadRosterDutyByDay.mockResolvedValue(new Map());
    m.listDeductions.mockResolvedValue([]);
  });

  it('a PENDING +1 detail delta on a 2-detail line is netted out of the line', async () => {
    const l = await line(2, [{ id: 1, details_delta: 1, amount_delta: 2, approval_status: 'PENDING' }]);
    expect(l).toMatchObject({ amount: 2, detailAmount: 2, numDetails: 2 });
    expect(l.pendingDelta).toMatchObject({ id: 1, approvalStatus: 'PENDING', amountDelta: 2 });
  });

  it('a REJECTED delta is netted out the same way and still surfaces on the line', async () => {
    const l = await line(2, [{ id: 1, details_delta: 1, amount_delta: 2, approval_status: 'REJECTED' }]);
    expect(l).toMatchObject({ amount: 2, detailAmount: 2 });
    expect(l.pendingDelta).toMatchObject({ id: 1, approvalStatus: 'REJECTED' });
  });

  it('an APPROVED delta leaves the line whole', async () => {
    const l = await line(2, [{ id: 1, details_delta: 1, amount_delta: 2, approval_status: 'APPROVED' }]);
    expect(l).toMatchObject({ amount: 4, detailAmount: 4 });
    expect(l.pendingDelta).toMatchObject({ id: 1, approvalStatus: 'APPROVED' });
  });

  it('a negative PENDING delta (claim lowered) adds the money back until approved', async () => {
    const l = await line(1, [{ id: 1, details_delta: -1, amount_delta: -2, approval_status: 'PENDING' }]);
    expect(l).toMatchObject({ amount: 4, detailAmount: 4 });
  });

  it('only the most recent delta counts (rows arrive newest first); never below zero', async () => {
    const l = await line(1, [
      { id: 2, details_delta: 3, amount_delta: 6, approval_status: 'PENDING' },
      { id: 1, details_delta: 1, amount_delta: 2, approval_status: 'APPROVED' },
    ]);
    expect(l).toMatchObject({ amount: 0, detailAmount: 0 });
    expect(l.pendingDelta).toMatchObject({ id: 2, approvalStatus: 'PENDING' });
  });

  it('no delta: no netting, pendingDelta null', async () => {
    const l = await line(2, []);
    expect(l).toMatchObject({ amount: 4, detailAmount: 4, pendingDelta: null });
  });
});
