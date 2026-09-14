/**
 * Employee Monthly Time Record — the two side-by-side incentive tables' rows
 * (fc_timesheet_incentive_rows), one set per employee-month-category.
 * Split out of timesheet.ts (800-line cap). All money DECIMAL(12,2) SGD.
 */
import sql from 'mssql';
import { getReadPool, getPool } from '@/lib/db';

/** Which of the two side-by-side incentive tables a row belongs to —
 *  DETAILING (CRSVC/CRRTL jobs) or RECOVERY (CRSR / breakdown jobs). */
export type IncentiveCategory = 'DETAILING' | 'RECOVERY';

export interface IncentiveRow {
  seq: number;
  category: IncentiveCategory;
  incentiveType: string;
  amountCcr: number | null;
  amountAdmin: number | null;
}

/** The record sheet's stock incentive types — seeds a blank month. */
export const DEFAULT_INCENTIVE_TYPES = [
  '$12/25 OT Trip',
  'Detailing $2',
  '$10 Daily WD Incentive',
  '$20 Saturday Incentive',
  '$2 Mobile Allowance',
  'KPI Incentive $50',
  'Part-Timer $14/Hr',
] as const;

export async function listIncentiveRows(email: string, month: string): Promise<IncentiveRow[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('email', sql.NVarChar(255), email.toLowerCase())
    .input('month', sql.VarChar(7), month)
    .query(`
      SELECT seq, category, incentive_type AS incentiveType,
             amount_ccr AS amountCcr, amount_admin AS amountAdmin
      FROM fc_timesheet_incentive_rows
      WHERE LOWER(email) = @email AND period_month = @month
      ORDER BY category ASC, seq ASC
    `);
  return result.recordset.map((r) => ({
    seq: Number(r.seq),
    category: String(r.category).toUpperCase() === 'RECOVERY' ? 'RECOVERY' : 'DETAILING',
    incentiveType: String(r.incentiveType),
    amountCcr: r.amountCcr == null ? null : Number(r.amountCcr),
    amountAdmin: r.amountAdmin == null ? null : Number(r.amountAdmin),
  }));
}

/** Replace one table's incentive rows wholesale — the editor submits the full
 *  list for its category (workshop/job-scope pattern: rows are added, edited
 *  and removed as a set, so a diff-merge buys nothing). The other category's
 *  rows are untouched. */
export async function saveIncentiveRows(args: {
  email: string;
  month: string;
  category: IncentiveCategory;
  rows: { incentiveType: string; amountCcr: number | null; amountAdmin: number | null }[];
  updatedByUserId?: number;
}): Promise<void> {
  const pool = await getPool();
  const email = args.email.toLowerCase();

  const del = pool
    .request()
    .input('email', sql.NVarChar(255), email)
    .input('month', sql.VarChar(7), args.month)
    .input('cat', sql.NVarChar(20), args.category);
  await del.query(
    'DELETE FROM fc_timesheet_incentive_rows WHERE LOWER(email) = @email AND period_month = @month AND category = @cat',
  );

  for (let i = 0; i < args.rows.length; i++) {
    const row = args.rows[i];
    await pool
      .request()
      .input('email', sql.NVarChar(255), email)
      .input('month', sql.VarChar(7), args.month)
      .input('cat', sql.NVarChar(20), args.category)
      .input('seq', sql.Int, i + 1)
      .input('type', sql.NVarChar(100), row.incentiveType.slice(0, 100))
      .input('ccr', sql.Decimal(12, 2), row.amountCcr)
      .input('admin', sql.Decimal(12, 2), row.amountAdmin)
      .input('uid', sql.Int, args.updatedByUserId ?? null)
      .query(`
        INSERT INTO fc_timesheet_incentive_rows (
          email, period_month, category, seq, incentive_type, amount_ccr, amount_admin, updated_by_user_id
        ) VALUES (@email, @month, @cat, @seq, @type, @ccr, @admin, @uid)
      `);
  }
}
