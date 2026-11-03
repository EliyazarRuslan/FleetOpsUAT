// Office read + edit of one incident case (spec 2026-10-23 §5). Legacy rows
// (incident_no NULL) read as 404 here — they keep the register drawer. Edits
// go through the casePatch table (constant column names, bound values), run
// in one transaction with a FIELD event per changed field (old → new).
import { getReadPool, sql } from '@/lib/db';
import { casePatchSchema, datetimeValue, patchEntries, type CaseFieldDef, type CasePatch, type PatchEntry } from '@/lib/accidents/casePatch';
import type { IncidentCaseDto } from '@/lib/accidents/web/types';
import { AccidentError } from '../errors';
import { recordEvent } from '../events';
import { sgWallSql, sgWallTime } from '../sqlTime';
import { inAccidentTransaction, requireAccidentSchema, type Actor, type Exec } from '../txn';

const notFound = () => new AccidentError('NOT_FOUND', 'Accident case not found');

const CASE_COLUMNS = `id, incident_no, vehicle_number, vehicle_type, status, severity, section, description,
  rental_agreement_no, driver_name, customer_id, COALESCE(current_customer, customer) AS customer, mx_accident_no,
  accident_at, notified_at, report_filed_at, claim_submitted_at, surveyor_at, repair_approved_at, vehicle_returned_at, cleared_at,
  insurer, policy_no, coverage, claiming, claim_status, claim_outcome, dispute_reason,
  workshop, workshop_job_id, est_ready_date, date_in_workshop, date_return, created_at, updated_at,
  DATEDIFF(day, COALESCE(accident_at, notified_at, created_at), COALESCE(cleared_at, GETDATE())) AS days_down,
  CASE WHEN date_in_workshop IS NOT NULL THEN DATEDIFF(day, date_in_workshop, COALESCE(date_return, GETDATE())) END AS days_in_ws`;

type CaseRow = Record<string, unknown> & { id: string; incident_no: string | null };

const iso = (v: unknown): string | null => (v instanceof Date || typeof v === 'string' ? new Date(v).toISOString() : null);
const text = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const num = (v: unknown): number | null => (v == null ? null : Math.max(0, Number(v)));

export function toIncidentCase(r: CaseRow): IncidentCaseDto {
  return {
    id: r.id,
    incidentNo: String(r.incident_no),
    vehicleNo: String(r.vehicle_number ?? ''),
    vehicleModel: text(r.vehicle_type),
    status: r.status as IncidentCaseDto['status'],
    severity: text(r.severity) as IncidentCaseDto['severity'],
    section: text(r.section),
    description: text(r.description),
    rentalAgreementNo: text(r.rental_agreement_no),
    driverName: text(r.driver_name),
    customerId: text(r.customer_id),
    customer: text(r.customer),
    mxAccidentNo: text(r.mx_accident_no),
    timeline: {
      accidentAt: iso(r.accident_at), notifiedAt: iso(r.notified_at), reportFiledAt: iso(r.report_filed_at),
      claimSubmittedAt: iso(r.claim_submitted_at), surveyorAt: iso(r.surveyor_at), repairApprovedAt: iso(r.repair_approved_at),
      vehicleReturnedAt: iso(r.vehicle_returned_at), clearedAt: iso(r.cleared_at),
    },
    insurance: {
      insurer: text(r.insurer), policyNo: text(r.policy_no), coverage: text(r.coverage), claiming: text(r.claiming),
      claimStatus: text(r.claim_status), claimOutcome: text(r.claim_outcome), disputeReason: text(r.dispute_reason),
    },
    repair: {
      workshop: text(r.workshop), workshopJobId: text(r.workshop_job_id), estReadyDate: iso(r.est_ready_date),
      dateInWs: iso(r.date_in_workshop), dateReturn: iso(r.date_return), daysInWs: num(r.days_in_ws),
    },
    daysDown: num(r.days_down),
    createdAt: iso(r.created_at) ?? '',
    updatedAt: iso(r.updated_at) ?? '',
  };
}

/** The incident case, or NOT_FOUND (missing or a legacy row). */
export async function getIncidentCase(caseId: string): Promise<IncidentCaseDto> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('id', sql.NVarChar(100), caseId)
    .query<CaseRow>(`SELECT ${CASE_COLUMNS} FROM fc_accident_cases WHERE id = @id`);
  const row = r.recordset[0];
  if (!row?.incident_no) throw notFound();
  return toIncidentCase(row);
}

/** Header facts (incident no. + plate) of an incident case; NOT_FOUND for legacy / missing. */
export async function incidentHeader(caseId: string): Promise<{ incidentNo: string; vehicleNo: string }> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('id', sql.NVarChar(100), caseId)
    .query<{ incident_no: string | null; vehicle_number: string }>('SELECT incident_no, vehicle_number FROM fc_accident_cases WHERE id = @id');
  const row = r.recordset[0];
  if (!row?.incident_no) throw notFound();
  return { incidentNo: row.incident_no, vehicleNo: row.vehicle_number };
}

const isTime = (def: CaseFieldDef): boolean => def.kind === 'datetime' || def.kind === 'date';

function bindType(def: CaseFieldDef) {
  return isTime(def) ? sql.VarChar(30) : sql.NVarChar(def.max ?? 20);
}

/** What is bound: dates / times as Singapore wall-time text (CONVERTed in SQL), whatever the process TZ. */
function sqlValue(def: CaseFieldDef, value: string | null): unknown {
  const v = bindValue(def, value);
  return v instanceof Date ? sgWallTime(v) : v;
}

const setClause = (e: PatchEntry): string => `${e.def.column} = ${isTime(e.def) ? sgWallSql(e.key) : `@${e.key}`}`;

function bindValue(def: CaseFieldDef, value: string | null): unknown {
  if (value === null) return null;
  if (def.kind === 'datetime') return datetimeValue(value);
  if (def.kind === 'date') return new Date(`${value}T00:00:00+08:00`);
  return value;
}

/** Comparable text of a stored value (dates as ISO) for the FIELD event. */
const shown = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : text(v));

async function lockedRow(exec: Exec, caseId: string, columns: string[]): Promise<Record<string, unknown>> {
  const r = await exec().input('id', sql.NVarChar(100), caseId)
    .query(`SELECT incident_no, ${columns.join(', ')} FROM fc_accident_cases WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`);
  const row = r.recordset[0] as Record<string, unknown> | undefined;
  if (!row?.incident_no) throw notFound();
  return row;
}

/** "Statement filed" records when a SIGNED statement went in — not settable before there is one. */
async function assertFiledStatement(exec: Exec, caseId: string): Promise<void> {
  const r = await exec().input('id', sql.NVarChar(100), caseId)
    .query("SELECT TOP 1 1 AS one FROM fc_accident_reports WHERE case_id = @id AND status = 'SIGNED'");
  if (r.recordset.length === 0) {
    throw new AccidentError('INVALID', 'Statement filed can only be set once the case has a signed statement');
  }
}

/** Apply an office edit; returns the keys that actually changed. */
export async function updateIncidentCase(caseId: string, raw: unknown, actor: Actor): Promise<string[]> {
  const parsed = casePatchSchema.safeParse(raw);
  if (!parsed.success) throw new AccidentError('INVALID', parsed.error.issues[0]?.message ?? 'Invalid change');
  const entries = patchEntries(parsed.data as CasePatch);
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    const before = await lockedRow(exec, caseId, entries.map((e) => e.def.column));
    const changed = entries
      .map((e) => ({ ...e, from: shown(before[e.def.column]), to: shown(bindValue(e.def, e.value)) }))
      .filter((e) => e.from !== e.to);
    if (changed.length === 0) return [];
    if (changed.some((e) => e.key === 'reportFiledAt' && e.value !== null)) await assertFiledStatement(exec, caseId);
    const req = exec().input('id', sql.NVarChar(100), caseId);
    for (const e of changed) req.input(e.key, bindType(e.def), sqlValue(e.def, e.value));
    await req.query(`UPDATE fc_accident_cases SET ${changed.map(setClause).join(', ')}, updated_at = GETDATE() WHERE id = @id`);
    // One request at a time on a transaction: the events are chained, not parallel.
    await changed.reduce((previous, e) => previous.then(() =>
      recordEvent(exec, caseId, { kind: 'FIELD', from: e.from, to: e.to, note: e.def.label }, actor)), Promise.resolve());
    return changed.map((e) => e.key);
  }, 'updateIncidentCase');
}
