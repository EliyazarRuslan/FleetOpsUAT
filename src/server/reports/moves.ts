// Reschedule history — fc_detailing_job_moves, the same table the Job
// Journey timeline reads. One row per schedule hop.
import { getReadPool, sql } from '@/lib/db';
import type { ReportRange } from './types';

/** Move reasons the planner writes, with the wording the journey uses. */
export const MOVE_REASON_LABEL: Record<string, string> = {
  MANUAL: 'Rescheduled manually',
  CARRY_FORWARD: 'Not taken — carried forward',
  PROMOTE: 'Promoted from wait list',
  REPL_REJECTED: 'Replacement rejected — moved to wait list',
};

export interface MoveRow {
  jobId: string;
  reason: string;
  reasonLabel: string;
  fromDate: string;
  fromSlot: string;
  toDate: string;
  toSlot: string;
  movedBy: string;
  at: Date | null;
  vehicleNumber: string;
  company: string;
}

/** Every schedule hop belonging to a job scheduled inside the range. */
export async function loadMoves(range: ReportRange): Promise<MoveRow[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.VarChar(10), range.from)
    .input('to', sql.VarChar(10), range.to)
    .query(`
      SELECT m.job_id, m.reason, m.from_slot, m.to_slot, m.moved_by, m.created_at,
             CONVERT(varchar(10), m.from_date, 23) AS from_date,
             CONVERT(varchar(10), m.to_date, 23) AS to_date,
             j.vehicle_number, j.company
      FROM fc_detailing_job_moves m
      JOIN fc_detailing_jobs j ON j.id = m.job_id
      WHERE j.job_date >= @from AND j.job_date <= @to
      ORDER BY m.created_at
    `);

  return (result.recordset ?? []).map((row: Record<string, unknown>) => {
    const reason = str(row.reason);
    return {
      jobId: str(row.job_id),
      reason,
      reasonLabel: MOVE_REASON_LABEL[reason] ?? reason,
      fromDate: str(row.from_date),
      fromSlot: str(row.from_slot),
      toDate: str(row.to_date),
      toSlot: str(row.to_slot),
      movedBy: str(row.moved_by),
      at: row.created_at instanceof Date ? row.created_at : null,
      vehicleNumber: str(row.vehicle_number),
      company: str(row.company),
    };
  });
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}
