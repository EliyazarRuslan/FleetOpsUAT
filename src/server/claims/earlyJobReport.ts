// The filed report the Early Job $25 rides on: the effective (un-amended,
// non-failed) report of the job's early visit.
import { sql } from '@/lib/db';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyJobPays, earlyJobState } from '@/lib/claims/earlyStart';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { hasEarlyJobSchema, readEarlyJob } from './earlyJobStore';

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

const NO_PAY_STATUS = new Set(['CANCELLED', 'FAILED']);

/**
 * Does the Early Job $25 ride on this report? Only while ON_TIME / RESTORED
 * (read from the decision log, never a client field), on the job's early visit
 * (Q1), for the CCR the Depart row names, on a job that is not cancelled or
 * failed (R6).
 */
export async function earlyJobPaysForReport(
  executor: ClaimExecutor,
  jobId: string,
  who: { visitSeq: number | null; mobileUserId: string },
): Promise<boolean> {
  if (!(await hasEarlyJobSchema(executor))) return false;
  const row = await readEarlyJob(executor, jobId);
  if (!row || NO_PAY_STATUS.has((row.status ?? '').trim().toUpperCase())) return false;
  if (!earlyJobPays(earlyJobState(row.earlyJob, row.latest?.decision ?? null))) return false;
  if (row.latest?.mobileUserId && row.latest.mobileUserId !== who.mobileUserId) return false;
  const seq = earlyVisitSeq(withPairSeqs(normalizeWorkshopScopes(row.pairsRaw)), row.jobRef, row.timeSlot);
  return who.visitSeq === null || who.visitSeq === seq;
}
