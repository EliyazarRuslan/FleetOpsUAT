import { describe, expect, it } from 'vitest';
import { rowReferences, statementSummary } from './summary';
import type { Statement, StatementRow } from './types';

const row = (over: Partial<StatementRow>): StatementRow => ({
  source: 'detailing',
  submissionId: 1,
  jobId: 'J1',
  detailId: null,
  vehicleNumber: 'SGP1234A',
  company: 'ACME',
  jobDate: '2026-10-10',
  workDate: '2026-10-10',
  submittedAt: null,
  numDetails: 1,
  majorClaimTier: null,
  majorClaimAmount: 0,
  tripAllowanceTotal: 10,
  vehExpenseAmount: 0,
  rplExpenseAmount: 0,
  approvalStatus: 'PENDING',
  ...over,
});

const statement: Statement = {
  rows: [
    row({ submissionId: 1, tripAllowanceTotal: 10.1, approvalStatus: 'PENDING' }),
    row({ submissionId: 2, tripAllowanceTotal: 20.2, approvalStatus: 'PENDING' }),
    row({ submissionId: 3, tripAllowanceTotal: 30, approvalStatus: 'APPROVED' }),
    row({ submissionId: 4, tripAllowanceTotal: 5, approvalStatus: 'REJECTED' }),
  ],
  totals: { jobs: 3, tripAllowance: 60.3, majorClaims: 0, expenses: 7.5 },
};

describe('statementSummary — money kept in separate buckets', () => {
  it('separates allowance awaiting approval from approved and rejected', () => {
    const s = statementSummary(statement);
    expect(s.allowance.pending).toEqual({ amount: 30.3, jobs: 2 });
    expect(s.allowance.approved).toEqual({ amount: 30, jobs: 1 });
    expect(s.allowance.rejected).toEqual({ amount: 5, jobs: 1 });
  });

  it('keeps pending + approved equal to the server counted allowance', () => {
    const s = statementSummary(statement);
    expect(s.allowance.pending.amount + s.allowance.approved.amount).toBeCloseTo(statement.totals.tripAllowance, 2);
  });

  it('reports job activity and declared expenses from the server totals, with no payment field', () => {
    const s = statementSummary(statement);
    expect(s.jobs).toBe(3);
    expect(s.expenses).toBe(7.5);
    expect(Object.keys(s)).not.toContain('paid');
  });

  it('never treats an unknown status as approved', () => {
    const s = statementSummary({ ...statement, rows: [row({ approvalStatus: 'PAID', tripAllowanceTotal: 9 })] });
    expect(s.allowance.approved.amount).toBe(0);
    expect(s.allowance.pending.amount).toBe(9);
  });
});

describe('rowReferences', () => {
  it('traces a row to its job and detail', () => {
    expect(rowReferences(row({ jobId: 'J9', detailId: 'D2' }))).toEqual(['Job J9', 'Detail D2']);
    expect(rowReferences(row({ jobId: 'J9', detailId: null }))).toEqual(['Job J9']);
    expect(rowReferences(row({ jobId: 'J9', detailId: 'J9' }))).toEqual(['Job J9']);
  });
});
