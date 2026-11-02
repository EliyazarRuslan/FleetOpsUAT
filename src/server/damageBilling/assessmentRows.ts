// Row-level reads and writes of fc_damage_assessments / _lines / _options,
// shared by the assessment operations. Every statement is parameterised; the
// row_version travels as CONVERT(VARCHAR(18), row_version, 1) ('0x…' hex).
import { z } from 'zod';
import { sql } from '@/lib/db';
import { EMPTY_OPTIONS, type AdjustedLine, type AssessmentOptions } from '@/lib/damageBilling/adjustments';
import { LINE_KINDS, type AssessmentStatus, type LineKind, type PriceTable } from '@/lib/damageBilling/types';
import { intOrNull, iso, rows, strOrNull, type Row } from '@/server/vendorPortal/sqlRows';
import type { Exec } from './txn';

export interface AssessmentHeader {
  id: string;
  ref: string;
  conditionId: string;
  voucherId: number;
  vehicleNumber: string;
  agreementNo: string | null;
  customerCode: string | null;
  customerName: string | null;
  priceTable: PriceTable;
  mileageAllowanceKm: number | null;
  status: AssessmentStatus;
  subtotal: number;
  gstRate: number;
  gstAmount: number;
  total: number;
  needsManager: boolean;
  managerApprovedBy: number | null;
  managerApprovedAt: string | null;
  createdBy: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  rowVersion: string;
  options: AssessmentOptions;
  /** M4 settle: the CCE's signature (typed name + time) and the stored PDF. */
  signedBy: number | null;
  signedByName: string | null;
  signedAt: string | null;
  pdfUrl: string | null;
  sentTo: string[];
  sentAt: string | null;
  chargeId: string | null;
  outcomeNote: string | null;
  confirmedStatus: string | null;
  workshopJobId: string | null;
}

export interface StoredLine {
  id: string;
  kind: LineKind;
  label: string;
  markIds: string[];
  panelIds: string[];
  quantity: number;
  unitRate: number | null;
  engineAmount: number | null;
  amount: number | null;
  adjustReason: string | null;
  raised: boolean;
  sort: number;
}

const optionsSchema = z.object({
  panelBeatingPanelIds: z.array(z.string()).catch([]),
  panelOverrides: z.record(z.string(), z.string()).catch({}),
  lineEdits: z.array(z.object({ lineKey: z.string(), amount: z.number().nullable(), reason: z.string().nullish() })).catch([]),
  manualLines: z.array(z.object({ id: z.string(), label: z.string(), amount: z.number(), reason: z.string() })).catch([]),
  removedLines: z.array(z.object({ lineKey: z.string(), reason: z.string() })).catch([]),
  approvedRaises: z.record(z.string(), z.number()).catch({}),
  managerNote: z.string().nullable().catch(null),
});

/** Defensive: bad JSON or shape → empty options (never throws). */
export function parseOptions(raw: unknown): AssessmentOptions {
  if (typeof raw !== 'string' || raw.trim() === '') return EMPTY_OPTIONS;
  try {
    const parsed = optionsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? { ...EMPTY_OPTIONS, ...parsed.data } : EMPTY_OPTIONS;
  } catch {
    return EMPTY_OPTIONS;
  }
}

const money = (v: unknown): number => Math.round(Number(v ?? 0) * 100) / 100;
const moneyOrNull = (v: unknown): number | null => (v == null ? null : money(v));

function jsonIds(raw: unknown): string[] {
  try {
    const v: unknown = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const HEADER_SQL = `
  SELECT a.id, a.ref, a.condition_id, a.voucher_id, a.vehicle_number, a.agreement_no, a.customer_code,
         a.customer_name, a.price_table, a.mileage_allowance_km, a.status, a.subtotal, a.gst_rate,
         a.gst_amount, a.total, a.needs_manager, a.manager_approved_by, a.manager_approved_at,
         a.created_by_user_id, a.created_at, a.updated_at,
         CONVERT(VARCHAR(18), a.row_version, 1) AS row_version, o.options,
         a.signed_by_user_id, su.full_name AS signed_by_name, a.signed_at, a.pdf_url, a.sent_to, a.sent_at,
         a.charge_id, a.outcome_note, a.confirmed_status, a.workshop_job_id
  FROM fc_damage_assessments a
  LEFT JOIN fc_damage_assessment_options o ON o.assessment_id = a.id
  LEFT JOIN users su ON su.id = a.signed_by_user_id`;

export function mapHeader(r: Row): AssessmentHeader {
  return {
    id: String(r.id),
    ref: String(r.ref),
    conditionId: String(r.condition_id),
    voucherId: Number(r.voucher_id),
    vehicleNumber: String(r.vehicle_number ?? ''),
    agreementNo: strOrNull(r.agreement_no),
    customerCode: strOrNull(r.customer_code),
    customerName: strOrNull(r.customer_name),
    priceTable: String(r.price_table) as PriceTable,
    mileageAllowanceKm: intOrNull(r.mileage_allowance_km),
    status: String(r.status) as AssessmentStatus,
    subtotal: money(r.subtotal),
    gstRate: Number(r.gst_rate ?? 0),
    gstAmount: money(r.gst_amount),
    total: money(r.total),
    needsManager: Boolean(r.needs_manager),
    managerApprovedBy: intOrNull(r.manager_approved_by),
    managerApprovedAt: iso(r.manager_approved_at),
    createdBy: intOrNull(r.created_by_user_id),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    rowVersion: String(r.row_version ?? ''),
    options: parseOptions(r.options),
    signedBy: intOrNull(r.signed_by_user_id),
    signedByName: strOrNull(r.signed_by_name),
    signedAt: iso(r.signed_at),
    pdfUrl: strOrNull(r.pdf_url),
    sentTo: String(r.sent_to ?? '').split(',').map((e) => e.trim()).filter(Boolean),
    sentAt: iso(r.sent_at),
    chargeId: strOrNull(r.charge_id),
    outcomeNote: strOrNull(r.outcome_note),
    confirmedStatus: strOrNull(r.confirmed_status),
    workshopJobId: strOrNull(r.workshop_job_id),
  };
}

/** Header by id; `lock` takes UPDLOCK + HOLDLOCK (inside a transaction). */
export async function readHeader(exec: Exec, id: string, lock = false): Promise<AssessmentHeader | null> {
  const hint = lock ? ' WITH (UPDLOCK, HOLDLOCK)' : '';
  const r = rows(await exec().input('id', sql.NVarChar(100), id).query(
    `${HEADER_SQL.replace('FROM fc_damage_assessments a', `FROM fc_damage_assessments a${hint}`)} WHERE a.id = @id`,
  ))[0];
  return r ? mapHeader(r) : null;
}

export async function findAssessmentIdByCondition(exec: Exec, conditionId: string, lock = false): Promise<string | null> {
  const hint = lock ? ' WITH (UPDLOCK, HOLDLOCK)' : '';
  const r = rows(await exec().input('condition_id', sql.NVarChar(100), conditionId).query(
    `SELECT id FROM fc_damage_assessments${hint} WHERE condition_id = @condition_id`,
  ))[0];
  return r ? String(r.id) : null;
}

export async function readLines(exec: Exec, assessmentId: string): Promise<StoredLine[]> {
  return rows(await exec().input('assessment_id', sql.NVarChar(100), assessmentId).query(`
    SELECT id, kind, label, mark_ids, panel_ids, quantity, unit_rate, engine_amount, amount, adjust_reason, raised, sort
    FROM fc_damage_assessment_lines WHERE assessment_id = @assessment_id ORDER BY sort, id`)).map((r) => ({
    id: String(r.id),
    kind: (LINE_KINDS as readonly string[]).includes(String(r.kind)) ? (String(r.kind) as LineKind) : 'MANUAL',
    label: String(r.label ?? ''),
    markIds: jsonIds(r.mark_ids),
    panelIds: jsonIds(r.panel_ids),
    quantity: Number(r.quantity ?? 0),
    unitRate: moneyOrNull(r.unit_rate),
    engineAmount: moneyOrNull(r.engine_amount),
    amount: moneyOrNull(r.amount),
    adjustReason: strOrNull(r.adjust_reason),
    raised: Boolean(r.raised),
    sort: Number(r.sort ?? 0),
  }));
}

/** Replace every line of an assessment in two statements (caller's transaction). */
export async function replaceLines(exec: Exec, assessmentId: string, lines: readonly AdjustedLine[], newId: () => string): Promise<void> {
  await exec().input('assessment_id', sql.NVarChar(100), assessmentId)
    .query('DELETE FROM fc_damage_assessment_lines WHERE assessment_id = @assessment_id');
  if (lines.length === 0) return;
  const req = exec().input('assessment_id', sql.NVarChar(100), assessmentId);
  const values = lines.map((l, i) => {
    req
      .input(`id${i}`, sql.NVarChar(100), newId())
      .input(`kind${i}`, sql.VarChar(16), l.kind)
      .input(`label${i}`, sql.NVarChar(200), l.label.slice(0, 200))
      .input(`mark_ids${i}`, sql.NVarChar(sql.MAX), JSON.stringify(l.markIds))
      .input(`panel_ids${i}`, sql.NVarChar(sql.MAX), JSON.stringify(l.panelIds))
      .input(`quantity${i}`, sql.Decimal(10, 2), l.quantity)
      .input(`unit_rate${i}`, sql.Decimal(12, 2), l.unitRate)
      .input(`engine_amount${i}`, sql.Decimal(12, 2), l.engineAmount)
      .input(`amount${i}`, sql.Decimal(12, 2), l.amount)
      .input(`adjust_reason${i}`, sql.NVarChar(500), l.adjustReason?.slice(0, 500) ?? null)
      .input(`raised${i}`, sql.Bit, l.raised)
      .input(`sort${i}`, sql.Int, i);
    return `(@id${i}, @assessment_id, @kind${i}, @label${i}, @mark_ids${i}, @panel_ids${i}, @quantity${i}, @unit_rate${i},
      @engine_amount${i}, @amount${i}, @adjust_reason${i}, @raised${i}, @sort${i})`;
  });
  await req.query(`
    INSERT INTO fc_damage_assessment_lines
      (id, assessment_id, kind, label, mark_ids, panel_ids, quantity, unit_rate, engine_amount, amount, adjust_reason, raised, sort)
    VALUES ${values.join(',\n      ')}`);
}

/** Upsert the options JSON (caller's transaction; the header row lock serialises writers). */
export async function writeOptions(exec: Exec, assessmentId: string, options: AssessmentOptions): Promise<void> {
  await exec()
    .input('assessment_id', sql.NVarChar(100), assessmentId)
    .input('options', sql.NVarChar(sql.MAX), JSON.stringify(options))
    .query(`
      UPDATE fc_damage_assessment_options SET options = @options, updated_at = GETDATE() WHERE assessment_id = @assessment_id;
      IF @@ROWCOUNT = 0
        INSERT INTO fc_damage_assessment_options (assessment_id, options) VALUES (@assessment_id, @options);`);
}
