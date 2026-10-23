// Loader for the accident analytics (spec 2026-10-23 §8): incident cases in a
// date window plus their live cost lines, as IncidentFact rows for the pure
// folds in @/lib/accidents/analytics. Dates leave SQL as yyyy-mm-dd strings
// (stored values are SGT wall time) and downtime is DATEDIFF'd there, so no
// timezone maths happens in JS. Two reads on the read pool.
import { getReadPool, sql } from '@/lib/db';
import type { IncidentFact, MonthRange } from '@/lib/accidents/analytics';
import { COST_CLAIM_TYPES, type AccidentSeverity, type CostClaimType } from '@/lib/accidents/vocabulary';
import { requireAccidentSchema } from './txn';

const STARTED = 'COALESCE(c.accident_at, c.notified_at, c.created_at)';
const ENDED = 'COALESCE(c.vehicle_returned_at, c.cleared_at)';
const IN_WINDOW = `c.incident_no IS NOT NULL AND ${STARTED} >= CAST(@from AS DATE) AND ${STARTED} < DATEADD(DAY, 1, CAST(@to AS DATE))`;

interface CaseRow {
  id: string;
  incident_no: string;
  vehicle_number: string;
  severity: string | null;
  status: string | null;
  driver_name: string | null;
  started_on: string;
  ended_on: string | null;
  downtime_days: number | null;
  location: string | null;
}

interface CostRow {
  case_id: string;
  claim_type: string;
  amount: number | string;
}

const severityOf = (v: string | null): AccidentSeverity | null => (v === 'MAJOR' || v === 'MINOR' ? v : null);
const isClaimType = (v: string): v is CostClaimType => (COST_CLAIM_TYPES as readonly string[]).includes(v);

export function toFacts(cases: readonly CaseRow[], costs: readonly CostRow[]): IncidentFact[] {
  const byCase = new Map<string, Partial<Record<CostClaimType, number>>>();
  for (const k of costs) {
    if (!isClaimType(k.claim_type)) continue;
    const entry = byCase.get(k.case_id) ?? {};
    entry[k.claim_type] = Math.round(((entry[k.claim_type] ?? 0) + Number(k.amount)) * 100) / 100;
    byCase.set(k.case_id, entry);
  }
  return cases.map((c) => ({
    caseId: c.id,
    incidentNo: c.incident_no,
    vehicle: c.vehicle_number,
    severity: severityOf(c.severity),
    status: c.status,
    driver: c.driver_name,
    startedOn: c.started_on,
    endedOn: c.ended_on,
    // Ended before it started (bad dates) = no downtime figure at all.
    downtimeDays: c.ended_on === null || c.downtime_days === null || Number(c.downtime_days) < 0 ? null : Number(c.downtime_days),
    location: c.location,
    costs: byCase.get(c.id) ?? {},
  }));
}

/** Incident cases whose accident date falls in `window` (inclusive SGT dates). */
export async function loadIncidentFacts(window: MonthRange): Promise<IncidentFact[]> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const bind = () => pool.request().input('from', sql.VarChar(10), window.from).input('to', sql.VarChar(10), window.to);
  const [cases, costs] = await Promise.all([
    bind().query<CaseRow>(`
      SELECT c.id, c.incident_no, c.vehicle_number, c.severity, c.status, c.driver_name,
             CONVERT(CHAR(10), ${STARTED}, 23) AS started_on,
             CONVERT(CHAR(10), ${ENDED}, 23) AS ended_on,
             DATEDIFF(DAY, ${STARTED}, ${ENDED}) AS downtime_days,
             loc.location
      FROM fc_accident_cases c
      OUTER APPLY (
        SELECT TOP 1 JSON_VALUE(r.form_data, '$.accident.location') AS location
        FROM fc_accident_reports r
        WHERE r.case_id = c.id AND r.status = 'SIGNED'
        ORDER BY r.signed_at DESC
      ) loc
      WHERE ${IN_WINDOW}`),
    bind().query<CostRow>(`
      SELECT k.case_id, k.claim_type, SUM(k.amount) AS amount
      FROM fc_accident_costs k
      JOIN fc_accident_cases c ON c.id = k.case_id
      WHERE k.deleted_at IS NULL AND ${IN_WINDOW}
      GROUP BY k.case_id, k.claim_type`),
  ]);
  return toFacts(cases.recordset, costs.recordset);
}
