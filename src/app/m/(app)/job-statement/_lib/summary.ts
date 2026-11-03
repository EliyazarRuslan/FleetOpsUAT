import { approvalBucket, type ApprovalBucket } from '@/lib/mobile/statusLanguage';
import type { Statement, StatementRow } from './types';

export interface MoneyLine {
  amount: number;
  jobs: number;
}

/**
 * The period's personal summary, kept in separate buckets so nothing is
 * renamed: job activity, allowance awaiting approval, allowance approved,
 * rejected, and expenses declared. There is deliberately no "paid" line —
 * the statement API carries no payment field.
 */
export interface StatementSummary {
  /** Jobs counted by the server (rejected excluded). */
  jobs: number;
  allowance: Record<ApprovalBucket, MoneyLine>;
  /** Major-job claims inside the counted allowance (server total). */
  majorClaims: number;
  /** Vehicle + replacement expenses declared on reports — not a reimbursement. */
  expenses: number;
}

const emptyLine = (): MoneyLine => ({ amount: 0, jobs: 0 });

/** Round to cents so float sums of DECIMAL(12,2) amounts display exactly. */
const cents = (n: number): number => Math.round(n * 100) / 100;

export function statementSummary(data: Statement): StatementSummary {
  const allowance: Record<ApprovalBucket, MoneyLine> = { pending: emptyLine(), approved: emptyLine(), rejected: emptyLine() };
  for (const row of data.rows) {
    const line = allowance[approvalBucket(row.approvalStatus)];
    line.amount = cents(line.amount + row.tripAllowanceTotal);
    line.jobs += 1;
  }
  return {
    jobs: data.totals.jobs,
    allowance,
    majorClaims: data.totals.majorClaims,
    expenses: data.totals.expenses,
  };
}

/**
 * ["Job J-123", "Detail D-9"] — the references that trace a row back to the
 * work, one per line (long refs never break mid-pair on a narrow phone).
 */
export function rowReferences(row: StatementRow): string[] {
  const job = `Job ${row.jobId}`;
  return row.detailId && row.detailId !== row.jobId ? [job, `Detail ${row.detailId}`] : [job];
}
