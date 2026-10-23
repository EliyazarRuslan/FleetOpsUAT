// Small read models for the mobile statement screens: the case header
// (incident no. + plate) and "my statements" for the Accident report list.
import { getReadPool, sql } from '@/lib/db';
import type { ReportStatus } from '@/lib/accidents/vocabulary';
import { requireAccidentSchema } from '../txn';

export interface CaseHeader {
  incidentNo: string | null;
  vehicleNo: string | null;
  /** Incident status (NULL on a legacy row) — mobile access ends at CLOSED. */
  status?: string | null;
}

export async function caseHeader(caseId: string): Promise<CaseHeader> {
  const pool = await getReadPool();
  const r = await pool.request().input('id', sql.NVarChar(100), caseId)
    .query<{ incident_no: string | null; vehicle_number: string | null; status: string | null }>(
      'SELECT incident_no, vehicle_number, status FROM fc_accident_cases WHERE id = @id',
    );
  const row = r.recordset[0];
  return { incidentNo: row?.incident_no ?? null, vehicleNo: row?.vehicle_number ?? null, status: row?.status ?? null };
}

export interface MyStatementRow {
  id: string;
  clientReportId: string | null;
  status: ReportStatus;
  incidentNo: string | null;
  vehicleNo: string | null;
  updatedAt: string;
}

const MY_LIMIT = 30;

/** The caller's own statements, newest first (void ones hidden). */
export async function listMyStatements(mobileUserId: string): Promise<MyStatementRow[]> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('m', sql.NVarChar(100), mobileUserId).query<{
    id: string; client_report_id: string | null; status: ReportStatus; incident_no: string | null;
    vehicle_number: string | null; updated_at: Date;
  }>(`
    SELECT TOP (${MY_LIMIT}) r.id, r.client_report_id, r.status, c.incident_no, c.vehicle_number, r.updated_at
    FROM fc_accident_reports r JOIN fc_accident_cases c ON c.id = r.case_id
    WHERE r.created_by_mobile_user_id = @m AND r.status <> 'VOID'
    ORDER BY r.updated_at DESC, r.id`);
  return r.recordset.map((x) => ({
    id: x.id, clientReportId: x.client_report_id, status: x.status, incidentNo: x.incident_no,
    vehicleNo: x.vehicle_number, updatedAt: new Date(x.updated_at).toISOString(),
  }));
}
