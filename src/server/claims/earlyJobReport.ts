// The filed report the Early Job $25 rides on: the effective (un-amended,
// non-failed) report of the job's early visit.
import { sql } from '@/lib/db';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import { earlyJobPays, earlyJobState } from '@/lib/claims/earlyStart';
import { earlyVisitOf, normEmail, reportTarget, type EarlyReportTarget } from './earlyJobVisit';
import type { ClaimExecutor } from './projectRunnerClaim';
import { hasEarlyJobSchema, readEarlyJob, type EarlyJobRow } from './earlyJobStore';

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
  early: EarlyReportTarget,
): Promise<EarlyReport | null> {
  const email = normEmail(early.ccrEmail);
  if (!email && !early.mobileUserId) return null;
  const r = await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('seq', sql.Int, early.seq)
    .input('mu', sql.NVarChar(100), early.mobileUserId)
    .input('email', sql.NVarChar(255), email || null)
    .input('single', sql.Int, early.ownPairs === 1 ? 1 : 0)
    .query<Record<string, unknown>>(`
      SELECT TOP 1 dr.id, dr.number_of_detail, dr.major_job_claim, dr.mobile_user_id, mu.email, mu.full_name
      FROM detailing_reports dr
      INNER JOIN mobile_users mu ON mu.id = dr.mobile_user_id
      WHERE dr.detailing_job_id = @job_id AND ${effectiveReportPredicate('dr')} AND dr.failed_at IS NULL
        AND ((@mu IS NOT NULL AND dr.mobile_user_id = @mu) OR (@mu IS NULL AND LOWER(mu.email) = @email))
        AND (dr.visit_seq = @seq OR (@single = 1 AND dr.visit_seq IS NULL))
      ORDER BY CASE WHEN dr.visit_seq = @seq THEN 0 ELSE 1 END, dr.submitted_at DESC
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

/** Another filed (effective, non-failed) report by this CCR on the job already carries the 25. */
async function callerHas25Report(
  executor: ClaimExecutor,
  jobId: string,
  mobileUserId: string,
  exceptSeq: number | null,
): Promise<boolean> {
  const r = await executor.request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('mu', sql.NVarChar(100), mobileUserId)
    .input('seq', sql.Int, exceptSeq)
    .query(`
      SELECT TOP 1 dr.id FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job_id AND dr.mobile_user_id = @mu
        AND ${effectiveReportPredicate('dr')} AND dr.failed_at IS NULL
        AND (@seq IS NULL OR dr.visit_seq IS NULL OR dr.visit_seq <> @seq)
        AND (',' + REPLACE(ISNULL(dr.major_job_claim, ''), ' ', '') + ',') LIKE '%,25,%'
    `);
  return r.recordset.length > 0;
}

/**
 * Does the Early Job $25 ride on this report? The SERVER decides which visit
 * pays: the early pair from the job's workshop_scopes, and only for the CCR who
 * departed (the log row's mobile user), even if the visit was reassigned since. The state is read from the decision log under the job
 * lock, so a concurrent Traffic decision serialises against the submit.
 * A client visitSeq must equal the early seq; a legacy submit (none) pays only
 * when the caller holds exactly one pair. Either way a pay is refused when the
 * caller already has another filed 25 on the job (for a different visit).
 */
export async function earlyJobPaysForReport(
  executor: ClaimExecutor,
  jobId: string,
  who: { visitSeq: number | null; mobileUserId: string; email: string },
): Promise<boolean> {
  if (!(await hasEarlyJobSchema(executor))) return false;
  const row = await readEarlyJob(executor, jobId, { lock: true });
  if (!row || NO_PAY_STATUS.has((row.status ?? '').trim().toUpperCase())) return false;
  if (!earlyJobPays(earlyJobState(row.earlyJob, row.latest?.decision ?? null))) return false;
  // The $25 stays with the CCR who departed (R4), whoever holds the pair now.
  // A paying row that names no CCR cannot prove who departed: strip.
  const departed = row.latest?.mobileUserId ?? null;
  if (!departed || departed !== who.mobileUserId) return false;
  const early = earlyVisitOf(row);
  if (!early) return false;
  if (who.visitSeq !== null && who.visitSeq !== early.seq) return false;
  // A legacy submit has only the pair to go on: it must be the caller's single pair.
  if (who.visitSeq === null && !(early.ccrEmail === normEmail(who.email) && early.ownPairs === 1)) return false;
  // One $25 per CCR per job: another filed 25 (a different visit) means this is not the early one.
  return !(await callerHas25Report(executor, jobId, who.mobileUserId, who.visitSeq));
}

/** Is the Early Job paying and does the departed CCR's filed report for the early visit carry the 25? */
export async function filedEarlyJob25(executor: ClaimExecutor, row: EarlyJobRow): Promise<boolean> {
  if (!earlyJobPays(earlyJobState(row.earlyJob, row.latest?.decision ?? null))) return false;
  const early = earlyVisitOf(row);
  if (!early) return false;
  const target = await reportTarget(executor, early, row.latest?.mobileUserId ?? null);
  const report = await findEarlyReport(executor, row.jobId, target);
  return Boolean(report?.tier?.split(',').some((t) => t.trim() === '25'));
}
