/**
 * fc_timesheet_deductions — CCE deductions attached to a specific receipt line
 * (a job report, the day's $10 Daily WD / $20 Saturday line, the roster duty
 * line, or a migrated legacy whole-day 'DAY' row). They reduce the day's net,
 * the month totals and the per-category AUTO amounts.
 *
 * Money DECIMAL(12,2) SGD. Rows are scoped by employee email; a delete must
 * name the same email so one employee's row cannot be removed through
 * another's sheet. Reads tolerate a missing table (pre-migration dev).
 * DDL: scripts/add-timesheet-line-deductions.ts
 */
import sql from 'mssql';
import { getPool, getReadPool } from '@/lib/db';
import type { IncentiveCategory, LedgerDeduction, LedgerTargetKind } from '@/lib/earningsLedger/types';

export const LEDGER_TARGET_KINDS: readonly LedgerTargetKind[] = ['JOB', 'DAILY_WD', 'SATURDAY', 'ROSTER_DUTY', 'DAY'];

export function isLedgerTargetKind(value: unknown): value is LedgerTargetKind {
  return typeof value === 'string' && (LEDGER_TARGET_KINDS as readonly string[]).includes(value);
}

interface DeductionRow {
  id: number;
  d: string;
  targetKind: string;
  targetRef: string | null;
  amount: number | string;
  remarks: string;
  byName: string | null;
  at: Date | string;
}

const toIso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v));

const toDeduction = (r: DeductionRow): LedgerDeduction => ({
  id: Number(r.id),
  date: r.d,
  targetKind: isLedgerTargetKind(r.targetKind) ? r.targetKind : 'DAY',
  targetRef: r.targetRef == null ? null : String(r.targetRef),
  amount: Number(r.amount),
  remarks: String(r.remarks ?? ''),
  byName: r.byName == null ? null : String(r.byName),
  at: toIso(r.at),
});

const SELECT_COLS = `
  d.id, CONVERT(varchar(10), d.work_date, 23) AS d, d.target_kind AS targetKind, d.target_ref AS targetRef,
  d.amount, d.remarks,
  COALESCE(NULLIF(LTRIM(RTRIM(d.created_by_name)), ''), NULLIF(LTRIM(RTRIM(u.full_name)), ''), u.email) AS byName,
  d.created_at AS at`;

let warnedMissing = false;

/** Deductions for one employee inside an inclusive yyyy-mm-dd window. */
export async function listDeductions(email: string, from: string, to: string): Promise<LedgerDeduction[]> {
  try {
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('email', sql.NVarChar(255), email.toLowerCase())
      .input('from', sql.Date, from)
      .input('to', sql.Date, to)
      .query<DeductionRow>(`
        SELECT ${SELECT_COLS}
        FROM fc_timesheet_deductions d
        LEFT JOIN users u ON u.id = d.created_by_user_id
        WHERE LOWER(d.email) = @email AND d.work_date BETWEEN @from AND @to
        ORDER BY d.work_date ASC, d.created_at ASC, d.id ASC
      `);
    return result.recordset.map(toDeduction);
  } catch (err) {
    // Pre-migration dev has no fc_timesheet_deductions yet — keep the sheet
    // rendering with zero deductions rather than failing the whole load.
    if (!warnedMissing) {
      warnedMissing = true;
      console.error('[timesheet/deductions] listDeductions failed — treating as none (run scripts/add-timesheet-line-deductions.ts):', err);
    }
    return [];
  }
}

export interface AddDeductionInput {
  email: string;
  date: string; // yyyy-mm-dd
  targetKind: LedgerTargetKind;
  /** report id for JOB, category for DAILY_WD/SATURDAY, null otherwise. */
  targetRef: string | null;
  amount: number; // > 0
  remarks: string;
  byUserId: number | null;
  byName: string | null;
}

export class DeductionInputError extends Error {}

function assertDeductionInput(input: AddDeductionInput): void {
  if (!isLedgerTargetKind(input.targetKind)) throw new DeductionInputError('Unknown deduction target');
  if (!(Number.isFinite(input.amount) && input.amount > 0)) throw new DeductionInputError('Deduction amount must be above zero');
  if (!input.remarks.trim()) throw new DeductionInputError('A reason is required');
  if ((input.targetKind === 'DAILY_WD' || input.targetKind === 'SATURDAY') && !isIncentiveCategory(input.targetRef)) {
    throw new DeductionInputError('Daily WD / Saturday deductions must name DETAILING or RECOVERY');
  }
  if (input.targetKind === 'JOB' && !input.targetRef?.trim()) throw new DeductionInputError('Job deductions must name the report');
}

export function isIncentiveCategory(value: unknown): value is IncentiveCategory {
  return value === 'DETAILING' || value === 'RECOVERY';
}

/** Insert one deduction; returns the stored row. */
export async function addDeduction(input: AddDeductionInput): Promise<LedgerDeduction> {
  assertDeductionInput(input);
  const targetRef = input.targetKind === 'ROSTER_DUTY' || input.targetKind === 'DAY' ? null : input.targetRef?.trim() ?? null;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('email', sql.NVarChar(255), input.email.toLowerCase())
    .input('date', sql.Date, input.date)
    .input('kind', sql.VarChar(16), input.targetKind)
    .input('ref', sql.NVarChar(120), targetRef)
    .input('amount', sql.Decimal(12, 2), Math.round(input.amount * 100) / 100)
    .input('remarks', sql.NVarChar(500), input.remarks.trim().slice(0, 500))
    .input('byId', sql.Int, input.byUserId)
    .input('byName', sql.NVarChar(200), input.byName)
    .query<{ id: number; at: Date }>(`
      INSERT INTO fc_timesheet_deductions
        (email, work_date, target_kind, target_ref, amount, remarks, created_by_user_id, created_by_name)
      OUTPUT INSERTED.id AS id, INSERTED.created_at AS at
      VALUES (@email, @date, @kind, @ref, @amount, @remarks, @byId, @byName)
    `);
  const row = result.recordset[0];
  return {
    id: Number(row.id),
    date: input.date,
    targetKind: input.targetKind,
    targetRef,
    amount: Math.round(input.amount * 100) / 100,
    remarks: input.remarks.trim().slice(0, 500),
    byName: input.byName,
    at: toIso(row.at),
  };
}

/** Delete one deduction, scoped to the employee's email. Returns the removed row or null. */
export async function deleteDeduction(id: number, email: string): Promise<LedgerDeduction | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('email', sql.NVarChar(255), email.toLowerCase())
    .query<DeductionRow>(`
      DELETE FROM fc_timesheet_deductions
      OUTPUT DELETED.id AS id, CONVERT(varchar(10), DELETED.work_date, 23) AS d,
        DELETED.target_kind AS targetKind, DELETED.target_ref AS targetRef, DELETED.amount, DELETED.remarks,
        DELETED.created_by_name AS byName, DELETED.created_at AS at
      WHERE id = @id AND LOWER(email) = @email
    `);
  const row = result.recordset[0];
  return row ? toDeduction(row) : null;
}

/**
 * Which incentive table a deduction counts against:
 *   JOB          → the report's category (lookup by report id; DETAILING when unknown)
 *   DAILY_WD /
 *   SATURDAY     → the category named in targetRef
 *   ROSTER_DUTY  → RECOVERY (roster duty is Recovery-only)
 *   DAY          → DETAILING (legacy whole-day rows carry no category; kept simple)
 */
export function deductionCategory(
  d: Pick<LedgerDeduction, 'targetKind' | 'targetRef'>,
  reportCategory: (reportId: string) => IncentiveCategory | undefined,
): IncentiveCategory {
  switch (d.targetKind) {
    case 'JOB':
      return (d.targetRef && reportCategory(d.targetRef)) || 'DETAILING';
    case 'DAILY_WD':
    case 'SATURDAY':
      return isIncentiveCategory(d.targetRef) ? d.targetRef : 'DETAILING';
    case 'ROSTER_DUTY':
      return 'RECOVERY';
    default:
      return 'DETAILING';
  }
}

/** Σ deductions per incentive table, broken down by the line kind they hit —
 *  lets each AUTO row (Daily WD / Saturday / Breakdown incentives / job lines)
 *  show only the deductions aimed at it. */
export type DeductionsByKind = Partial<Record<LedgerTargetKind, number>>;

export function groupDeductionsByKind(
  deductions: readonly LedgerDeduction[],
  reportCategory: (reportId: string) => IncentiveCategory | undefined,
): { detailing: DeductionsByKind; recovery: DeductionsByKind } {
  const out = { detailing: {} as DeductionsByKind, recovery: {} as DeductionsByKind };
  for (const d of deductions) {
    const bucket = deductionCategory(d, reportCategory) === 'RECOVERY' ? out.recovery : out.detailing;
    bucket[d.targetKind] = Math.round(((bucket[d.targetKind] ?? 0) + d.amount) * 100) / 100;
  }
  return out;
}

/** Σ deductions per incentive table. */
export function splitDeductionsByCategory(
  deductions: readonly LedgerDeduction[],
  reportCategory: (reportId: string) => IncentiveCategory | undefined,
): { detailing: number; recovery: number } {
  let detailing = 0;
  let recovery = 0;
  for (const d of deductions) {
    if (deductionCategory(d, reportCategory) === 'RECOVERY') recovery += d.amount;
    else detailing += d.amount;
  }
  return { detailing: Math.round(detailing * 100) / 100, recovery: Math.round(recovery * 100) / 100 };
}
