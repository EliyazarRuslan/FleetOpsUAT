// Incentive ledger reads for the reports.
//
// The ledger table is `fc_incentives` (there is no fc_incentive_ledger) —
// same table src/server/incentives.ts writes. `amount` is an SGD amount, not
// cents. `earned_at` can be null on older rows, so the accrual window falls
// back to created_at.
import { getReadPool, sql } from '@/lib/db';
import type { ReportRange } from './types';

/** Which timestamp the range applies to: when the incentive was accrued, or
 *  when it was actually paid out. */
export type IncentiveBasis = 'earned' | 'paid';

export interface IncentiveRow {
  id: string;
  driver: string;
  jobId: string;
  jobType: string;
  role: string;
  amount: number;
  status: string;
  periodMonth: string;
  earnedAt: Date | null;
  paidAt: Date | null;
  approvedAt: Date | null;
}

const EARNED_AT = 'COALESCE(earned_at, created_at)';

/**
 * Ledger rows inside the range.
 *
 * `basis: 'paid'` windows on paid_at and returns only PAID rows — the only
 * defensible reading of "incentives paid in this period". `basis: 'earned'`
 * windows on the accrual stamp and returns every status.
 */
export async function loadIncentives(range: ReportRange, basis: IncentiveBasis): Promise<IncentiveRow[]> {
  const pool = await getReadPool();
  const where = basis === 'paid'
    ? `status = 'PAID' AND paid_at >= @from AND paid_at < @toExclusive`
    : `${EARNED_AT} >= @from AND ${EARNED_AT} < @toExclusive`;

  const result = await pool
    .request()
    .input('from', sql.VarChar(10), range.from)
    // paid_at / earned_at are datetimes — compare against the day after `to`
    // so the last day of the range is included in full.
    .input('toExclusive', sql.VarChar(10), nextDay(range.to))
    .query(`
      SELECT id, driver_name, job_id, job_type, role, amount, status, period_month,
             earned_at, paid_at, approved_at, created_at
      FROM fc_incentives
      WHERE ${where}
      ORDER BY ${EARNED_AT}
    `);

  return (result.recordset ?? []).map((row: Record<string, unknown>) => ({
    id: str(row.id),
    driver: str(row.driver_name),
    jobId: str(row.job_id),
    jobType: str(row.job_type),
    role: str(row.role),
    amount: Number(row.amount ?? 0),
    status: str(row.status).toUpperCase(),
    periodMonth: str(row.period_month),
    earnedAt: asDate(row.earned_at) ?? asDate(row.created_at),
    paidAt: asDate(row.paid_at),
    approvedAt: asDate(row.approved_at),
  }));
}

function nextDay(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

function asDate(value: unknown): Date | null {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}
