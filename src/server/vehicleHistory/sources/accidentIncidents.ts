// Vehicle History — accident INCIDENT cases (spec 2026-10-23 §7).
//
// An incident case (incident_no set) has typed dates and an event trail in
// fc_accident_events, so its timeline comes from there: the accident itself
// (accident_at), "reported", every status move, "repaired & cleared" and any
// booking-hold override. Each row links to the case drawer. Legacy register
// rows keep the free-text treatment in ./accident.ts. Only used while the
// flag is on and the accident-management schema exists.
import { getReadPool, sql } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import { holdCaseHref } from '@/lib/accidents/bookingHold';
import { STATUS_LABELS, isAccidentStatus } from '@/lib/accidents/vocabulary';
import { hasAccidentManagementSchema } from '@/server/accidents/schema';
import type { TimeRange, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine } from '../util';

type Pool = Awaited<ReturnType<typeof getReadPool>>;

export async function incidentHistoryOn(pool: Pool): Promise<boolean> {
  return accidentSasEnabled() && hasAccidentManagementSchema(pool);
}

export interface IncidentEventRow {
  /** fc_accident_events.id, or 'accident' for the accident_at row. */
  event_id: string;
  case_id: string;
  incident_no: string;
  severity: string | null;
  kind: 'ACCIDENT' | 'STATUS' | 'BOOKING_OVERRIDE';
  from_value: string | null;
  to_value: string | null;
  note: string | null;
  actor_name: string | null;
  at: Date | null;
}

const statusLabel = (v: string | null): string | null => (isAccidentStatus(v) ? STATUS_LABELS[v] : v);
const severityLabel = (v: string | null): string | null => (v === 'MAJOR' ? 'Major' : v === 'MINOR' ? 'Minor' : null);

function titleOf(r: IncidentEventRow): string {
  if (r.kind === 'ACCIDENT') return `Accident ${r.incident_no}`;
  if (r.kind === 'BOOKING_OVERRIDE') return 'Accident hold overridden';
  if (!r.from_value && r.to_value === 'REPORTED') return 'Accident reported';
  if (r.to_value === 'CLOSED') return 'Accident repaired & cleared';
  return `Accident case: ${statusLabel(r.to_value) ?? 'updated'}`;
}

function detailOf(r: IncidentEventRow): string | undefined {
  if (r.kind === 'ACCIDENT') return detailLine(severityLabel(r.severity));
  if (r.kind === 'BOOKING_OVERRIDE') return detailLine(r.to_value, r.note);
  const from = r.from_value ? `from ${statusLabel(r.from_value)}` : null;
  return detailLine(from, r.note);
}

export function incidentTimelineEvent(r: IncidentEventRow): VehicleTimelineEvent | null {
  return event(r.at, {
    id: `accident:${r.case_id}:${r.event_id}`,
    type: 'accident',
    title: titleOf(r),
    actor: oneLine(r.actor_name),
    detail: detailOf(r),
    link: holdCaseHref(r.case_id),
    meta: metaOf({ 'Incident no.': r.incident_no, Severity: severityLabel(r.severity) }),
  });
}

/** Timeline kinds shown on the vehicle (FIELD / COST / REPORT stay on the case). */
const KINDS = "('STATUS', 'BOOKING_OVERRIDE')";

export async function fetchIncidentEvents(pool: Pool, plate: string, range: TimeRange): Promise<VehicleTimelineEvent[]> {
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), plate)
    .input('from', sql.DateTime2, range.from)
    .input('to', sql.DateTime2, range.to)
    .query<IncidentEventRow>(`
      SELECT TOP (${ROW_CAP}) * FROM (
        SELECT CAST(e.id AS NVARCHAR(30)) AS event_id, c.id AS case_id, c.incident_no, c.severity, e.kind,
               e.from_value, e.to_value, e.note, e.at,
               COALESCE(NULLIF(u.full_name, ''), NULLIF(mu.full_name, ''), mu.email) AS actor_name
        FROM fc_accident_events e
        JOIN fc_accident_cases c ON c.id = e.case_id
        LEFT JOIN users u ON u.id = e.actor_user_id
        LEFT JOIN mobile_users mu ON mu.id = e.actor_mobile_user_id
        WHERE c.vehicle_number = @plate AND c.incident_no IS NOT NULL
          AND e.kind IN ${KINDS} AND e.at >= @from AND e.at < @to
        UNION ALL
        SELECT 'accident', c.id, c.incident_no, c.severity, 'ACCIDENT', NULL, NULL, NULL, c.accident_at, NULL
        FROM fc_accident_cases c
        WHERE c.vehicle_number = @plate AND c.incident_no IS NOT NULL
          AND c.accident_at >= @from AND c.accident_at < @to
      ) t
      ORDER BY at DESC`);
  return compact(result.recordset.map(incidentTimelineEvent));
}

/** Event count + earliest, matching what fetchIncidentEvents can return. */
export async function incidentEventStats(pool: Pool, plate: string): Promise<{ total: number; earliest: Date | null }> {
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), plate)
    .query<{ total: number; earliest: Date | null }>(`
      SELECT COUNT(*) AS total, MIN(at) AS earliest FROM (
        SELECT e.at FROM fc_accident_events e JOIN fc_accident_cases c ON c.id = e.case_id
        WHERE c.vehicle_number = @plate AND c.incident_no IS NOT NULL AND e.kind IN ${KINDS}
        UNION ALL
        SELECT accident_at FROM fc_accident_cases
        WHERE vehicle_number = @plate AND incident_no IS NOT NULL AND accident_at IS NOT NULL
      ) t`);
  return result.recordset[0] ?? { total: 0, earliest: null };
}
