import { getPool, getReadPool, sql } from '@/lib/db';
import type { RosterAdjustment } from '@/lib/breakdownRoster/types';
import { RosterInputError } from './errors';

/**
 * fc_breakdown_roster_adjustments — explicit, signed per-person per-month
 * corrections with a reason (payout error recovery etc.). Money DECIMAL(12,2).
 */

const MONTH_RE = /^\d{4}-\d{2}$/;

function assertMonth(month: string): void {
  if (!MONTH_RE.test(month)) throw new RosterInputError('period_month must be yyyy-mm');
}

interface AdjRow {
  id: number;
  periodMonth: string;
  userId: string;
  amount: number | string;
  reason: string;
  createdBy: string | null;
  createdAt: Date | string;
}

const toAdjustment = (r: AdjRow): RosterAdjustment => ({
  id: r.id,
  periodMonth: r.periodMonth.trim(),
  userId: r.userId,
  amount: Number(r.amount),
  reason: r.reason,
  createdBy: r.createdBy,
  createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
});

export async function listAdjustments(month: string): Promise<RosterAdjustment[]> {
  assertMonth(month);
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('month', sql.Char(7), month)
    .query<AdjRow>(`
      SELECT a.id, a.period_month AS periodMonth, a.user_id AS userId, a.amount, a.reason,
        COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), u.email) AS createdBy,
        a.created_at AS createdAt
      FROM fc_breakdown_roster_adjustments a
      LEFT JOIN users u ON u.id = a.created_by_user_id
      WHERE a.period_month = @month
      ORDER BY a.created_at ASC, a.id ASC
    `);
  return result.recordset.map(toAdjustment);
}

export interface AddAdjustmentArgs {
  periodMonth: string;
  userId: string;
  amount: number; // signed SGD
  reason: string;
  byUserId: number;
}

export async function addAdjustment(args: AddAdjustmentArgs): Promise<RosterAdjustment> {
  assertMonth(args.periodMonth);
  const pool = await getPool();
  const result = await pool
    .request()
    .input('month', sql.Char(7), args.periodMonth)
    .input('userId', sql.NVarChar(100), args.userId)
    .input('amount', sql.Decimal(12, 2), args.amount)
    .input('reason', sql.NVarChar(300), args.reason)
    .input('by', sql.Int, args.byUserId)
    .query<{ id: number; createdAt: Date }>(`
      INSERT INTO fc_breakdown_roster_adjustments (period_month, user_id, amount, reason, created_by_user_id)
      OUTPUT INSERTED.id AS id, INSERTED.created_at AS createdAt
      VALUES (@month, @userId, @amount, @reason, @by)
    `);
  const row = result.recordset[0];
  return {
    id: row.id,
    periodMonth: args.periodMonth,
    userId: args.userId,
    amount: args.amount,
    reason: args.reason,
    createdBy: null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

/** Returns the deleted row (for the audit trail) or null when no such id. */
export async function deleteAdjustment(id: number): Promise<RosterAdjustment | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query<AdjRow>(`
      DELETE FROM fc_breakdown_roster_adjustments
      OUTPUT DELETED.id AS id, DELETED.period_month AS periodMonth, DELETED.user_id AS userId,
        DELETED.amount AS amount, DELETED.reason AS reason, NULL AS createdBy, DELETED.created_at AS createdAt
      WHERE id = @id
    `);
  const row = result.recordset[0];
  return row ? toAdjustment(row) : null;
}
