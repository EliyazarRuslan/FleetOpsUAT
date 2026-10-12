import { describe, expect, it } from 'vitest';
import { CASE_STATUS_FILTER_OPTIONS, caseStatus, isOpenCaseStatus } from './caseStatus';

// Rows carry their planner job too; caseStatus must ignore it.
type Input = Parameters<typeof caseStatus>[0] & { sourceJob?: { status: string } | null };
const make = (over: Partial<Input> = {}): Input => ({
  status: 'OPEN', recoveryStatus: null, holderName: null, sourceJob: null, ...over,
});
const job = (status: string) => ({ status });

describe('caseStatus precedence', () => {
  it('cancelled wins over everything (SPB2038D: case resolved, recovery cancelled, nobody holding)', () => {
    expect(caseStatus(make({ status: 'RESOLVED', recoveryStatus: 'CANCELLED' }))).toBe('CANCELLED');
    expect(caseStatus(make({ status: 'CANCELLED', recoveryStatus: 'CANCELLED', holderName: 'Ali' }))).toBe('CANCELLED');
    expect(caseStatus(make({ recoveryStatus: 'cancelled' }))).toBe('CANCELLED');
  });

  it('only the case record closes a case as resolved', () => {
    expect(caseStatus(make({ status: 'RESOLVED', recoveryStatus: 'DISPATCHED' }))).toBe('RESOLVED');
  });

  it('ignores the planner job status — case and job are independent', () => {
    expect(caseStatus(make({ holderName: 'Ali', sourceJob: job('COMPLETED') }))).toBe('DISPATCHED');
    expect(caseStatus(make({ holderName: 'Ali', sourceJob: job('CANCELLED') }))).toBe('DISPATCHED');
    expect(caseStatus(make({ sourceJob: job('CANCELLED') }))).toBe('UNCLAIMED');
    expect(caseStatus(make({ recoveryStatus: 'ONSITE', sourceJob: job('COMPLETED') }))).toBe('ONSITE');
  });

  it('field lifecycle beats the pool holder for open cases', () => {
    // The report route completes the dispatch, so a recovered case has no active holder.
    expect(caseStatus(make({ recoveryStatus: 'RECOVERED' }))).toBe('RECOVERED');
    expect(caseStatus(make({ recoveryStatus: 'onsite', holderName: 'Ali' }))).toBe('ONSITE');
  });

  it('otherwise dispatched when someone holds it, else unclaimed', () => {
    expect(caseStatus(make({ holderName: 'Ali', recoveryStatus: null }))).toBe('DISPATCHED');
    expect(caseStatus(make({ holderName: '  ', recoveryStatus: 'DISPATCHED' }))).toBe('UNCLAIMED');
    expect(caseStatus(make({ sourceJob: job('WORKSHOP') }))).toBe('UNCLAIMED');
  });
});

describe('open vs closed', () => {
  it('only resolved and cancelled are closed', () => {
    expect(isOpenCaseStatus('UNCLAIMED')).toBe(true);
    expect(isOpenCaseStatus('RECOVERED')).toBe(true);
    expect(isOpenCaseStatus('RESOLVED')).toBe(false);
    expect(isOpenCaseStatus('CANCELLED')).toBe(false);
  });
});

describe('status filter options', () => {
  it('lists every real status, including Cancelled', () => {
    expect(CASE_STATUS_FILTER_OPTIONS.map((o) => o.label)).toEqual([
      'All statuses', 'Unclaimed', 'Dispatched', 'On site', 'Recovered', 'Resolved', 'Cancelled',
    ]);
  });
});
