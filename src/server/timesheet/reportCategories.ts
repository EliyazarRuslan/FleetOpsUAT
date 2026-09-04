/**
 * Report id → incentive category for one employee over a window. Used to
 * attribute JOB deductions (targetRef = report id) to the DETAILING or
 * RECOVERY table. Same identity rule as the timesheet grid: a detailing-stream
 * report is RECOVERY when it is a CRSR job or a BREAKDOWN planner slot; every
 * breakdown-stream report is RECOVERY.
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import type { IncentiveCategory } from '@/lib/earningsLedger/types';

/** Only runs a query when there are ids to resolve. Inclusive yyyy-mm-dd window. */
export async function loadReportCategories(
  mobileUserId: string,
  from: string,
  to: string,
  neededIds: readonly string[],
): Promise<Map<string, IncentiveCategory>> {
  const out = new Map<string, IncentiveCategory>();
  if (neededIds.length === 0) return out;
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), mobileUserId)
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<{ id: string | number; recovery: number }>(`
      SELECT dr.id,
        CASE WHEN dr.time_slot = 'BREAKDOWN'
               OR UPPER(COALESCE(NULLIF(LTRIM(RTRIM(dr.detail_no)), ''), j.detail_id, '')) LIKE 'CRSR%'
             THEN 1 ELSE 0 END AS recovery
      FROM detailing_reports dr
      LEFT JOIN fc_detailing_jobs j ON j.id = dr.detailing_job_id
      WHERE dr.mobile_user_id = @id
        AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) BETWEEN @from AND @to
      UNION ALL
      SELECT br.id, 1 AS recovery
      FROM breakdown_reports br
      WHERE br.mobile_user_id = @id
        AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) BETWEEN @from AND @to
    `);
  const wanted = new Set(neededIds);
  for (const r of result.recordset) {
    const id = String(r.id);
    if (wanted.has(id)) out.set(id, Number(r.recovery) === 1 ? 'RECOVERY' : 'DETAILING');
  }
  return out;
}
