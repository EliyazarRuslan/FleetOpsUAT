// The filed report the Early Job $25 rides on: the effective (un-amended,
// non-failed) report of the job's early visit.
import { sql } from '@/lib/db';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import type { ClaimExecutor } from './projectRunnerClaim';

export interface EarlyReport {
  reportId: string;
  numberOfDetail: number;
  tier: string | null;
  mobileUserId: string;
  ccrEmail: string | null;
  ccrName: string | null;
}

export async function findEarlyReport(
  executor: ClaimExecutor,
  jobId: string,
  visitSeq: number | null,
): Promise<EarlyReport | null> {
  const r = await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('seq', sql.Int, visitSeq)
    .query<Record<string, unknown>>(`
      SELECT TOP 1 dr.id, dr.number_of_detail, dr.major_job_claim, dr.mobile_user_id, mu.email, mu.full_name
      FROM detailing_reports dr
      LEFT JOIN mobile_users mu ON mu.id = dr.mobile_user_id
      WHERE dr.detailing_job_id = @job_id AND ${effectiveReportPredicate('dr')} AND dr.failed_at IS NULL
        AND (@seq IS NULL OR dr.visit_seq IS NULL OR dr.visit_seq = @seq)
      ORDER BY dr.submitted_at DESC
    `);
  const hit = r.recordset[0];
  if (!hit) return null;
  return {
    reportId: String(hit.id),
    numberOfDetail: Number(hit.number_of_detail ?? 0),
    tier: hit.major_job_claim == null || hit.major_job_claim === '' ? null : String(hit.major_job_claim),
    mobileUserId: String(hit.mobile_user_id),
    ccrEmail: hit.email == null ? null : String(hit.email),
    ccrName: hit.full_name == null ? null : String(hit.full_name),
  };
}
