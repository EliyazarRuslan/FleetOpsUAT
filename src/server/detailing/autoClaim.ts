import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { accrueIncentiveForJob } from '@/server/incentives';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';

let amendmentSchemaReady: boolean | null = null;

/** Test seam — the schema check is cached per process. */
export function __resetAutoClaimSchemaCache(): void {
  amendmentSchemaReady = null;
}

/**
 * True once scripts/add-claim-amendments.ts has run (visit_seq and the
 * superseded predicate below need its columns). Checked once per process;
 * while false auto-claim writes nothing and logs once so a visit completion
 * on a half-migrated database never throws or files a malformed row.
 */
async function hasAmendmentSchema(pool: Awaited<ReturnType<typeof getPool>>): Promise<boolean> {
  if (amendmentSchemaReady != null) return amendmentSchemaReady;
  const res = await pool
    .request()
    .query<{ ready: number }>(
      "SELECT CASE WHEN COL_LENGTH('detailing_reports', 'visit_seq') IS NOT NULL THEN 1 ELSE 0 END AS ready",
    );
  amendmentSchemaReady = Number(res.recordset[0]?.ready ?? 0) === 1;
  if (!amendmentSchemaReady) {
    console.error('[autoClaim] amendment columns missing — run scripts/add-claim-amendments.ts — auto-claim disabled until then');
  }
  return amendmentSchemaReady;
}

/**
 * Auto-claim the trip incentive when a CCR completes a job scope on mobile
 * (scope-completed "Completed Job" press, or the Return press on an RTR leg).
 *
 * The Detailing Report form used to be the ONLY thing that paid — a CCR who
 * finished via the visit buttons earned nothing until they filed the form.
 * This writes the same money trail the form would, without the form:
 *
 *   1. detailing_reports row (auto_claimed = 1) — ONE PER VISIT (job, CCR,
 *      visit_seq), dated the day the visit was completed, 1 detail + the
 *      per-detail allowance. Feeds the Incentives → Timesheet grid and the
 *      per-visit claim projection (projectRunnerClaim merges real and auto
 *      rows by visit_seq, so a filed form for visit 1 and an auto row for
 *      visit 2 both count).
 *   2. fc_runner_submissions PENDING claim (source 'AUTO', one per job+CCR) —
 *      surfaces under Incentives → CCR Claims for approval; totals are the
 *      sum of the CCR's effective auto rows on the job.
 *   3. fc_incentives ledger accrual (idempotent, one per job).
 *
 * Guards are scoped to the visit: a real (filed, effective) report for THIS
 * visit_seq blocks the auto row, and a second press on the same visit is a
 * no-op. Pairs without a seq (legacy) match only NULL-seq rows. The mobile
 * submit route (detailing-reports) drops the auto row for the visit the form
 * carries (all of the CCR's effective auto rows on the job when the form has
 * no visit_seq); superseded auto rows are history and are never deleted.
 * Failed-visit pay rows (failed_at set, src/server/claims/failedVisitClaim.ts)
 * are auto rows too but stand alone: never merged into here, never deleted.
 *
 * Best-effort contract: callers wrap in try/catch — a claim failure must never
 * fail the visit completion itself.
 */
export async function autoClaimScopeVisit(args: {
  jobId: string;
  mobileUserId: string;
  email: string;
  fullName: string | null;
  /** Stable pair seq of the visit being completed (withPairSeqs); null for a legacy pair. */
  visitSeq: number | null;
}): Promise<void> {
  const { jobId, mobileUserId, visitSeq } = args;
  const pool = await getPool();
  if (!(await hasAmendmentSchema(pool))) return;

  // The CCR already filed a real report for THIS visit — nothing to
  // auto-claim. A filed row without a seq (pre-migration form) blocks too.
  const real = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('seq', sql.Int, visitSeq)
    .query(`
      SELECT TOP 1 id FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job AND dr.mobile_user_id = @user AND dr.auto_claimed = 0
        AND ${effectiveReportPredicate('dr')}
        AND (@seq IS NULL OR dr.visit_seq = @seq OR dr.visit_seq IS NULL)
    `);
  if (real.recordset[0]) return;

  // One auto row per visit, ever — a Return press followed by Completed Job
  // on the same pair must not pay twice.
  const existing = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('seq', sql.Int, visitSeq)
    .query<{ id: string }>(`
      SELECT TOP 1 id FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job AND dr.mobile_user_id = @user AND dr.auto_claimed = 1
        AND dr.failed_at IS NULL AND ${effectiveReportPredicate('dr')}
        AND ((@seq IS NULL AND dr.visit_seq IS NULL) OR dr.visit_seq = @seq)
    `);
  if (existing.recordset[0]) return;

  const rateResult = await pool
    .request()
    .query<{ amount_sgd: number }>(
      "SELECT amount_sgd FROM fc_runner_rates WHERE key_name = 'per_detail' AND active = 1",
    );
  const perDetail = Number(rateResult.recordset[0]?.amount_sgd ?? 0);

  const jobRow = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .query<{ vehicle_number: string | null; detail_id: string | null }>(
      'SELECT vehicle_number, detail_id FROM fc_detailing_jobs WHERE id = @job',
    );
  const vehicleNumber = jobRow.recordset[0]?.vehicle_number ?? null;

  await pool
    .request()
    .input('id', sql.NVarChar(100), `drauto_${randomUUID()}`)
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('veh', sql.NVarChar(50), vehicleNumber)
    .input('rate', sql.Decimal(10, 2), perDetail)
    .input('seq', sql.Int, visitSeq)
    .query(`
      INSERT INTO detailing_reports (
        id, detailing_job_id, mobile_user_id, vehicle_number,
        detail_date, number_of_detail, total_trip_allowance,
        auto_claimed, submitted_at, visit_seq
      ) VALUES (
        @id, @job, @user, @veh,
        CAST(GETDATE() AS DATE), 1, @rate,
        1, GETDATE(), @seq
      )
    `);

  // Claim for finance approval — one AUTO row per (job, CCR). A second CCR
  // on the same job must not overwrite the first (the old uq_rs_job unique
  // on job_id alone dropped Hussin-style HQ-return claims).
  const totals = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<{ numDetails: number; tripTotal: number }>(`
      SELECT COALESCE(SUM(number_of_detail), 0) AS numDetails,
             COALESCE(SUM(total_trip_allowance), 0) AS tripTotal
      FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job AND dr.mobile_user_id = @user AND dr.auto_claimed = 1
        AND dr.failed_at IS NULL AND ${effectiveReportPredicate('dr')}
    `);
  const numDetails = Number(totals.recordset[0]?.numDetails ?? 0);
  const tripTotal = Number(totals.recordset[0]?.tripTotal ?? 0);

  const claim = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<{ id: number; source: string }>(
      `SELECT TOP 1 id, source FROM fc_runner_submissions
       WHERE job_id = @job AND mobile_user_id = @user`,
    );
  const existingClaim = claim.recordset[0];
  if (!existingClaim) {
    await pool
      .request()
      .input('job', sql.NVarChar(100), jobId)
      .input('user', sql.NVarChar(100), mobileUserId)
      .input('email', sql.VarChar(255), args.email)
      .input('num', sql.Int, numDetails)
      .input('total', sql.Decimal(10, 2), tripTotal)
      .query(`
        INSERT INTO fc_runner_submissions (
          token, job_id, num_details, trip_allowance_total,
          ccr_email, mobile_user_id, source,
          veh_expense_declared, rpl_expense_declared, approval_status
        ) VALUES (
          NULL, @job, @num, @total,
          @email, @user, 'AUTO',
          0, 0, 'PENDING'
        )
      `);
  } else if (existingClaim.source === 'AUTO') {
    await pool
      .request()
      .input('id', sql.Int, existingClaim.id)
      .input('num', sql.Int, numDetails)
      .input('total', sql.Decimal(10, 2), tripTotal)
      .query(`
        UPDATE fc_runner_submissions
        SET num_details = @num, trip_allowance_total = @total
        WHERE id = @id AND approval_status = 'PENDING'
      `);
  }

  // Ledger accrual — idempotent (one incentive per job), never throws.
  await accrueIncentiveForJob({
    jobType: 'DETAILING',
    jobId,
    completerName: args.fullName || args.email,
    role: 'ccr',
    sourceRef: jobRow.recordset[0]?.detail_id ?? jobId,
  }).catch(() => {});
}
