// Incidents register read model (spec 2026-10-23 §5): incident cases only
// (incident_no set; legacy rows stay on the Backlog / Repair Done registers).
// Filters bind as parameters; the WHERE fragments are constants. Days down
// runs from the accident (else the report) to clearance, or to today.
import { getReadPool, sql } from '@/lib/db';
import {
  INCIDENT_EXPORT_MAX, INCIDENT_PAGE_SIZE, type IncidentListResponse, type IncidentQuery, type IncidentRow,
} from '@/lib/accidents/incidentList';
import type { AccidentStatus } from '@/lib/accidents/vocabulary';
import { requireAccidentSchema } from '../txn';

type Filters = Omit<IncidentQuery, 'page'>;

interface Bind {
  name: string;
  type: sql.ISqlType;
  value: unknown;
}

/** WHERE clauses + bound values for the filters (pure; tested). */
export function incidentWhere(f: Filters): { clauses: string[]; binds: Bind[] } {
  const clauses = ['c.incident_no IS NOT NULL'];
  const binds: Bind[] = [];
  const add = (clause: string, name: string, type: sql.ISqlType, value: unknown) => {
    clauses.push(clause);
    binds.push({ name, type, value });
  };
  if (f.status === 'OPEN') clauses.push("c.status <> 'CLOSED'");
  else if (f.status) add('c.status = @status', 'status', sql.NVarChar(20), f.status);
  if (f.severity) add('c.severity = @severity', 'severity', sql.NVarChar(10), f.severity);
  if (f.claimStatus) add('c.claim_status = @claim_status', 'claim_status', sql.NVarChar(20), f.claimStatus);
  if (f.from) add('COALESCE(c.accident_at, c.created_at) >= @from', 'from', sql.DateTime2(), new Date(`${f.from}T00:00:00+08:00`));
  if (f.to) add('COALESCE(c.accident_at, c.created_at) < DATEADD(day, 1, @to)', 'to', sql.DateTime2(), new Date(`${f.to}T00:00:00+08:00`));
  if (f.q) add('(c.vehicle_number LIKE @q OR c.incident_no LIKE @q)', 'q', sql.NVarChar(80), `%${f.q.replace(/[[%_]/g, '[$&]')}%`);
  return { clauses, binds };
}

const ROW_COLUMNS = `c.id, c.incident_no, c.vehicle_number, c.status, c.severity, c.claim_status, c.insurer, c.workshop,
  c.accident_at, c.updated_at,
  DATEDIFF(day, COALESCE(c.accident_at, c.notified_at, c.created_at), COALESCE(c.cleared_at, GETDATE())) AS days_down`;

interface Row {
  id: string;
  incident_no: string;
  vehicle_number: string;
  status: AccidentStatus;
  severity: IncidentRow['severity'];
  claim_status: IncidentRow['claimStatus'];
  insurer: string | null;
  workshop: string | null;
  accident_at: Date | null;
  updated_at: Date;
  days_down: number | null;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

export function toIncidentRow(r: Row): IncidentRow {
  return {
    id: r.id, incidentNo: r.incident_no, vehicleNo: r.vehicle_number, status: r.status, severity: r.severity,
    daysDown: r.days_down == null ? null : Math.max(0, Number(r.days_down)), claimStatus: r.claim_status,
    insurer: r.insurer, workshop: r.workshop, accidentAt: iso(r.accident_at), updatedAt: new Date(r.updated_at).toISOString(),
  };
}

async function filtered(f: Filters) {
  const pool = await getReadPool();
  const { clauses, binds } = incidentWhere(f);
  const request = () => binds.reduce((req, b) => req.input(b.name, b.type, b.value), pool.request());
  return { pool, where: clauses.join(' AND '), request };
}

export async function listIncidents(query: IncidentQuery): Promise<IncidentListResponse> {
  await requireAccidentSchema();
  const { page, ...f } = query;
  const { pool, where, request } = await filtered(f);
  const offset = (page - 1) * INCIDENT_PAGE_SIZE;
  const [rows, total, counts] = await Promise.all([
    request().input('offset', sql.Int, offset).input('take', sql.Int, INCIDENT_PAGE_SIZE).query<Row>(`
      SELECT ${ROW_COLUMNS} FROM fc_accident_cases c WHERE ${where}
      ORDER BY c.updated_at DESC, c.id DESC OFFSET @offset ROWS FETCH NEXT @take ROWS ONLY`),
    request().query<{ total: number }>(`SELECT COUNT(*) AS total FROM fc_accident_cases c WHERE ${where}`),
    pool.request().query<{ status: AccidentStatus; cnt: number }>(
      'SELECT status, COUNT(*) AS cnt FROM fc_accident_cases WHERE incident_no IS NOT NULL GROUP BY status'),
  ]);
  return {
    rows: rows.recordset.map(toIncidentRow),
    total: Number(total.recordset[0]?.total ?? 0),
    page,
    pageSize: INCIDENT_PAGE_SIZE,
    counts: Object.fromEntries(counts.recordset.map((c) => [c.status, Number(c.cnt)])),
  };
}

/** Every filtered row (capped) for the .xlsx export, newest first. */
export async function exportIncidents(f: Filters): Promise<IncidentRow[]> {
  await requireAccidentSchema();
  const { where, request } = await filtered(f);
  const r = await request().input('take', sql.Int, INCIDENT_EXPORT_MAX).query<Row>(`
    SELECT TOP (@take) ${ROW_COLUMNS} FROM fc_accident_cases c WHERE ${where}
    ORDER BY c.updated_at DESC, c.id DESC`);
  return r.recordset.map(toIncidentRow);
}
