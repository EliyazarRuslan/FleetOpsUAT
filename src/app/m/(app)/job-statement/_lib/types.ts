export interface StatementRow {
  /** Claim table of origin — submissionIds are only unique per source. */
  source: 'detailing' | 'breakdown';
  submissionId: number;
  jobId: string;
  detailId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  /** Planner job date — shown only when it differs from the work day. */
  jobDate: string | null;
  /** Day the work was done — the period, grouping and chart basis. */
  workDate: string | null;
  submittedAt: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number;
  tripAllowanceTotal: number;
  vehExpenseAmount: number;
  rplExpenseAmount: number;
  approvalStatus: string;
}

export interface Statement {
  rows: StatementRow[];
  totals: { jobs: number; tripAllowance: number; majorClaims: number; expenses: number };
}

const SGD_FORMAT = new Intl.NumberFormat('en-SG', { style: 'currency', currency: 'SGD' });
export const SGD_COMPACT = new Intl.NumberFormat('en-SG', {
  style: 'currency', currency: 'SGD', notation: 'compact', maximumFractionDigits: 1,
});

export const sgd = (n: number): string => SGD_FORMAT.format(n);

/** Allowance a row adds to the totals — rejected claims count for nothing. */
export const countedAllowance = (row: StatementRow): number =>
  row.approvalStatus === 'REJECTED' ? 0 : row.tripAllowanceTotal;

/** Stable React key across both claim tables. */
export const rowKey = (row: StatementRow): string => `${row.source}-${row.submissionId}`;
