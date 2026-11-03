// Accident cost lines (spec 2026-10-23 §3.2). Amounts are DECIMAL(12,2) SGD:
// bound as normalised decimal strings, read back via CONVERT(VARCHAR) and
// totalled by SQL, so no float ever touches money. Lines are soft-deleted
// and every change is a COST event (old → new) on the case timeline.
import { getReadPool, sql } from '@/lib/db';
import {
  costInputSchema, costPatchSchema, LEGACY_EXCESS_COLUMNS, legacyExcessLines,
  type CostInputRaw, type CostPatchRaw, type LegacyExcessLine,
} from '@/lib/accidents/costs';
import type { CostClaimType, CostPayer, CostType } from '@/lib/accidents/vocabulary';
import { AccidentError } from './errors';
import { recordEvent } from './events';
import { inAccidentTransaction, newId, requireAccidentSchema, type Actor, type Exec } from './txn';

interface CostRow {
  case_id: string;
  cost_type: CostType;
  claim_type: CostClaimType;
  payer: CostPayer;
  amount: string;
  invoice_no: string | null;
  note: string | null;
}

const describeLine = (c: Pick<CostRow, 'cost_type' | 'claim_type' | 'payer' | 'amount'>) =>
  `${c.cost_type} · ${c.claim_type} · ${c.payer} · ${c.amount}`;

function valid<T>(r: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } }): T {
  if (!r.success) throw new AccidentError('INVALID', r.error.issues[0]?.message ?? 'Invalid cost line');
  return r.data;
}

async function assertCase(exec: Exec, caseId: string): Promise<void> {
  const r = await exec().input('id', sql.NVarChar(100), caseId).query('SELECT id FROM fc_accident_cases WITH (UPDLOCK) WHERE id = @id');
  if (r.recordset.length === 0) throw new AccidentError('NOT_FOUND', 'Accident case not found');
}

async function lockCost(exec: Exec, costId: string): Promise<CostRow> {
  const r = await exec().input('id', sql.NVarChar(100), costId).query<CostRow>(`
    SELECT case_id, cost_type, claim_type, payer, CONVERT(VARCHAR(20), amount) AS amount, invoice_no, note
    FROM fc_accident_costs WITH (UPDLOCK) WHERE id = @id AND deleted_at IS NULL`);
  const row = r.recordset[0];
  if (!row) throw new AccidentError('NOT_FOUND', 'Cost line not found');
  return row;
}

export async function addCost(caseId: string, input: CostInputRaw, actor: Actor): Promise<{ id: string }> {
  const c = valid(costInputSchema.safeParse(input));
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    await assertCase(exec, caseId);
    const id = newId();
    await exec()
      .input('id', sql.NVarChar(100), id)
      .input('case_id', sql.NVarChar(100), caseId)
      .input('cost_type', sql.VarChar(20), c.costType)
      .input('claim_type', sql.VarChar(12), c.claimType)
      .input('payer', sql.VarChar(12), c.payer)
      .input('amount', sql.Decimal(12, 2), c.amount)
      .input('invoice_no', sql.NVarChar(100), c.invoiceNo || null)
      .input('note', sql.NVarChar(500), c.note || null)
      .input('created_by', sql.Int, actor.userId ?? null)
      .query(`
        INSERT INTO fc_accident_costs (id, case_id, cost_type, claim_type, payer, amount, invoice_no, note, created_by, updated_by)
        VALUES (@id, @case_id, @cost_type, @claim_type, @payer, @amount, @invoice_no, @note, @created_by, @created_by)`);
    const to = describeLine({ cost_type: c.costType, claim_type: c.claimType, payer: c.payer, amount: c.amount });
    await recordEvent(exec, caseId, { kind: 'COST', from: null, to, note: c.invoiceNo ? `Invoice ${c.invoiceNo}` : null }, actor);
    return { id };
  }, 'addCost');
}

/** Column + bind type per patchable field (constants — never user input). */
const PATCH_COLUMNS = {
  costType: ['cost_type', () => sql.VarChar(20)],
  claimType: ['claim_type', () => sql.VarChar(12)],
  payer: ['payer', () => sql.VarChar(12)],
  amount: ['amount', () => sql.Decimal(12, 2)],
  invoiceNo: ['invoice_no', () => sql.NVarChar(100)],
  note: ['note', () => sql.NVarChar(500)],
} as const;

export async function updateCost(costId: string, patch: CostPatchRaw, actor: Actor): Promise<void> {
  const p = valid(costPatchSchema.safeParse(patch));
  await requireAccidentSchema();
  await inAccidentTransaction(async (exec) => {
    const before = await lockCost(exec, costId);
    const req = exec().input('id', sql.NVarChar(100), costId).input('updated_by', sql.Int, actor.userId ?? null);
    const sets: string[] = [];
    for (const [key, value] of Object.entries(p) as Array<[keyof typeof PATCH_COLUMNS, string | undefined]>) {
      const [column, type] = PATCH_COLUMNS[key];
      req.input(column, type(), value || null);
      sets.push(`${column} = @${column}`);
    }
    await req.query(`UPDATE fc_accident_costs SET ${sets.join(', ')}, updated_by = @updated_by, updated_at = GETDATE() WHERE id = @id`);
    const after = {
      cost_type: p.costType ?? before.cost_type,
      claim_type: p.claimType ?? before.claim_type,
      payer: p.payer ?? before.payer,
      amount: p.amount ?? before.amount,
    };
    await recordEvent(exec, before.case_id, { kind: 'COST', from: describeLine(before), to: describeLine(after) }, actor);
  }, 'updateCost');
}

export async function deleteCost(costId: string, actor: Actor): Promise<void> {
  await requireAccidentSchema();
  await inAccidentTransaction(async (exec) => {
    const before = await lockCost(exec, costId);
    await exec().input('id', sql.NVarChar(100), costId).input('by', sql.Int, actor.userId ?? null)
      .query('UPDATE fc_accident_costs SET deleted_at = GETDATE(), deleted_by = @by WHERE id = @id');
    await recordEvent(exec, before.case_id, { kind: 'COST', from: describeLine(before), to: null, note: 'Line removed' }, actor);
  }, 'deleteCost');
}

export interface CostTotals {
  total: string;
  byClaimType: Partial<Record<CostClaimType, string>>;
  byPayer: Partial<Record<CostPayer, string>>;
}

interface TotalRow {
  claim_type: CostClaimType | null;
  payer: CostPayer | null;
  g_claim: number;
  g_payer: number;
  /** NULL on the grand-total row when the case has no lines. */
  total: string | null;
}

export function shapeTotals(rows: TotalRow[]): CostTotals {
  const out: CostTotals = { total: '0.00', byClaimType: {}, byPayer: {} };
  for (const r of rows) {
    if (r.total === null) continue;
    if (r.g_claim && r.g_payer) out.total = r.total;
    else if (!r.g_claim && r.claim_type) out.byClaimType[r.claim_type] = r.total;
    else if (!r.g_payer && r.payer) out.byPayer[r.payer] = r.total;
  }
  return out;
}

export interface CostLine {
  id: string;
  costType: CostType;
  claimType: CostClaimType;
  payer: CostPayer;
  amount: string;
  invoiceNo: string | null;
  note: string | null;
  createdBy: number | null;
  createdAt: Date;
}

interface LineRow extends Omit<CostRow, 'case_id'> {
  id: string;
  created_by: number | null;
  created_at: Date;
}

export async function listCosts(caseId: string): Promise<{ lines: CostLine[]; totals: CostTotals; legacy: LegacyExcessLine[] }> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const bind = () => pool.request().input('case_id', sql.NVarChar(100), caseId);
  const [lines, totals, legacy] = await Promise.all([
    bind().query<LineRow>(`
      SELECT id, cost_type, claim_type, payer, CONVERT(VARCHAR(20), amount) AS amount, invoice_no, note, created_by, created_at
      FROM fc_accident_costs
      WHERE case_id = @case_id AND deleted_at IS NULL
      ORDER BY created_at, id`),
    bind().query<TotalRow>(`
      SELECT claim_type, payer, GROUPING(claim_type) AS g_claim, GROUPING(payer) AS g_payer,
             CONVERT(VARCHAR(20), SUM(amount)) AS total
      FROM fc_accident_costs
      WHERE case_id = @case_id AND deleted_at IS NULL
      GROUP BY GROUPING SETS ((claim_type), (payer), ())`),
    bind().query<Record<string, unknown>>(`SELECT ${LEGACY_EXCESS_COLUMNS.join(', ')} FROM fc_accident_cases WHERE id = @case_id`),
  ]);
  return {
    lines: lines.recordset.map((l) => ({
      id: l.id, costType: l.cost_type, claimType: l.claim_type, payer: l.payer, amount: l.amount,
      invoiceNo: l.invoice_no, note: l.note, createdBy: l.created_by, createdAt: l.created_at,
    })),
    totals: shapeTotals(totals.recordset),
    legacy: legacy.recordset[0] ? legacyExcessLines(legacy.recordset[0]) : [],
  };
}
