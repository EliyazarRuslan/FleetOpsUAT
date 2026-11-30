import { getReadPool, sql } from '@/lib/db';
import { sgTimestampMinute } from '@/lib/sgTime';
import {
  OUTCOME_ACTIONS,
  OUTSOURCE_LABEL,
  outcomeSummary,
  resolveVehicleOutcome,
  type ResolvedOutcome,
} from '@/lib/recoveries/vehicleOutcome';

/**
 * Shared filter for Recovery Completed — the page API
 * (GET /api/recoveries/completed) and the xlsx export use the same WHERE so
 * the download always matches what the list shows.
 *
 * Completed recovery job = planner BREAKDOWN lane (or a CRSR job ref) with
 * status COMPLETED. The date range is on the completion stamp (updated_at,
 * SGT wall time), inclusive of both days.
 */
export interface CompletedRecoveryFilters {
  q: string;
  from: string | null;
  to: string | null;
}

export class CompletedFilterError extends Error {}

export interface SqlInput {
  name: string;
  value: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SEARCH = 100;
const EXPORT_LIMIT = 5000;

const RECOVERY_JOB = `(j.time_slot = 'BREAKDOWN' OR j.detail_id LIKE 'CRSR%') AND j.status = 'COMPLETED'`;
const SEARCH_CLAUSE = `(
  j.vehicle_number LIKE @q OR j.detail_id LIKE @q OR j.company LIKE @q
  OR j.username LIKE @q OR j.completed_by LIKE @q OR j.job_pic LIKE @q
  OR j.send_to_workshop LIKE @q
)`;

function parseDate(raw: string | null, label: string): string | null {
  const value = raw?.trim() ?? '';
  if (!value) return null;
  const valid = ISO_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
  if (!valid) throw new CompletedFilterError(`${label} must be a date (yyyy-mm-dd)`);
  return value;
}

export function parseCompletedRecoveryFilters(params: URLSearchParams): CompletedRecoveryFilters {
  const from = parseDate(params.get('from'), 'from');
  const to = parseDate(params.get('to'), 'to');
  if (from && to && from > to) throw new CompletedFilterError('from date is after to date');
  return { q: (params.get('q') ?? '').trim().slice(0, MAX_SEARCH), from, to };
}

export function completedRecoveryWhere(filters: CompletedRecoveryFilters): { where: string; inputs: SqlInput[] } {
  const parts: Array<{ clause: string; input: SqlInput } | null> = [
    filters.q ? { clause: SEARCH_CLAUSE, input: { name: 'q', value: `%${filters.q}%` } } : null,
    filters.from ? { clause: 'j.updated_at >= @from', input: { name: 'from', value: filters.from } } : null,
    filters.to ? { clause: 'j.updated_at < DATEADD(day, 1, @to)', input: { name: 'to', value: filters.to } } : null,
  ];
  const active = parts.filter((p): p is { clause: string; input: SqlInput } => p !== null);
  return {
    where: [RECOVERY_JOB, ...active.map((p) => p.clause)].join(' AND '),
    inputs: active.map((p) => p.input),
  };
}

/** Bind every filter value as a typed parameter — dates as DATE, search as NVARCHAR. */
export function bindCompletedInputs(req: sql.Request, inputs: readonly SqlInput[]): sql.Request {
  return inputs.reduce(
    (r, i) => r.input(i.name, i.name === 'q' ? sql.NVarChar(MAX_SEARCH + 2) : sql.Date, i.value),
    req,
  );
}

const str = (v: unknown): string => (v == null ? '' : String(v));

/**
 * Latest Recovery Form outcome per job (fc_detailing_job_actions, written on
 * submit). Correlated on `j`; selects outcome_action / outcome_destination /
 * outcome_by / outcome_at. Action kinds are fixed literals.
 */
export const OUTCOME_APPLY = `
  OUTER APPLY (
    SELECT TOP 1 a.action AS outcome_action, a.detail AS outcome_destination,
      a.actor_name AS outcome_by, a.created_at AS outcome_at
    FROM fc_detailing_job_actions a
    WHERE a.job_id = j.id AND a.action IN (${OUTCOME_ACTIONS.map((a) => `'${a}'`).join(', ')})
    ORDER BY a.created_at DESC, a.id DESC
  ) oc`;

export interface CompletedOutcomeFields {
  vehicle_outcome: ResolvedOutcome | null;
  /** SRT who recorded it — null when inferred. */
  outcome_by: string | null;
  outcome_at: string | null;
}

/** Row columns from OUTCOME_APPLY + bc.tow_vendor → the client's outcome fields. */
export function vehicleOutcomeOf(r: Record<string, unknown>): CompletedOutcomeFields {
  const vehicle_outcome = resolveVehicleOutcome({
    action: r.outcome_action as string | null | undefined,
    destination: r.outcome_destination as string | null | undefined,
    towVendor: r.tow_vendor as string | null | undefined,
  });
  const recorded = vehicle_outcome !== null && !vehicle_outcome.inferred;
  const at = r.outcome_at;
  return {
    vehicle_outcome,
    outcome_by: recorded ? ((r.outcome_by as string | null) ?? null) : null,
    outcome_at: recorded && at != null ? (at instanceof Date ? at.toISOString() : String(at)) : null,
  };
}

/** Rows for the "recovery-completed" xlsx export (newest first, capped). */
export async function exportCompletedRecoveries(filters: CompletedRecoveryFilters): Promise<Record<string, unknown>[]> {
  const { where, inputs } = completedRecoveryWhere(filters);
  const pool = await getReadPool();
  const result = await bindCompletedInputs(pool.request(), inputs).query(`
    SELECT TOP ${EXPORT_LIMIT} j.detail_id, j.vehicle_number, j.vehicle_model, j.company,
      j.username, j.contact_number, j.attended_by, j.completed_by, j.send_to_workshop,
      j.action_taken, j.replacement_vehicle, j.remarks,
      CONVERT(varchar(10), j.job_date, 23) AS job_date, j.updated_at AS completed_at,
      bc.summary AS case_summary, bc.location AS case_location, bc.tow_vendor,
      oc.outcome_action, oc.outcome_destination
    FROM fc_detailing_jobs j
    LEFT JOIN breakdown_cases bc ON bc.source_detailing_job_id = j.id
    ${OUTCOME_APPLY}
    WHERE ${where}
    ORDER BY j.updated_at DESC
  `);
  return result.recordset.map((r: Record<string, unknown>) => completedRecoveryExportRow(r));
}

/** One export row from the export query's columns (outcome via {@link vehicleOutcomeOf}). */
export function completedRecoveryExportRow(r: Record<string, unknown>): Record<string, unknown> {
  const { vehicle_outcome: o } = vehicleOutcomeOf(r);
  return {
    'Job Ref': str(r.detail_id),
    'Vehicle': str(r.vehicle_number),
    'Model': str(r.vehicle_model),
    'Company': str(r.company),
    'Customer Name (Driver)': str(r.username),
    'Contact': str(r.contact_number),
    'Incident': str(r.case_summary),
    'Location': str(r.case_location),
    'Attended By': str(r.attended_by),
    'Completed By': str(r.completed_by),
    'Vehicle Outcome': o ? outcomeSummary(o.outcome, o.destination) : '',
    'Outsource Type': o?.outsourceType ? OUTSOURCE_LABEL[o.outsourceType] : '',
    'Workshop': str(r.send_to_workshop),
    'Action Taken': str(r.action_taken),
    'Replacement Vehicle': str(r.replacement_vehicle),
    'Remarks': str(r.remarks),
    'Job Date': str(r.job_date),
    'Completed At': sgTimestampMinute(r.completed_at as Date | string | null),
  };
}
