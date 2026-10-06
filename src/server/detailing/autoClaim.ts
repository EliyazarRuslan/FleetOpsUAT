import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { accrueIncentiveForJob } from '@/server/incentives';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';

/**
 * Auto-claim the trip incentive when a CCR completes a job scope on mobile
 * (scope-completed "Completed Job" press, or the Return press on an RTR leg).
 *
 * The Detailing Report form used to be the ONLY thing that paid — a CCR who
 * finished via the visit buttons earned nothing until they filed the form.
 * This writes the same money trail the form would, without the form:
 *
 *   1. detailing_reports row (auto_claimed = 1) — one per (job, CCR); a second
 *      completed visit increments number_of_detail and the allowance. Feeds
 *      the Incentives → Timesheet grid.
 *   2. fc_runner_submissions PENDING claim (source 'AUTO', one per job) —
 *      surfaces under Incentives → CCR Claims for approval.
 *   3. fc_incentives ledger accrual (idempotent, one per job).
 *
 * When the CCR later files the REAL Detailing Report, the report route deletes
 * the auto rows first — the filed form always wins (see detailing-reports).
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
}): Promise<void> {
  const { jobId, mobileUserId } = args;
  const pool = await getPool();

  // The CCR already filed a real report for this job — nothing to auto-claim.
  const real = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .query(`
      SELECT TOP 1 id FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job AND dr.mobile_user_id = @user AND dr.auto_claimed = 0
        AND ${effectiveReportPredicate('dr')}
    `);
  if (real.recordset[0]) return;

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

  // One auto report row per (job, CCR); each further completed visit on the
  // same job adds a detail + another per-detail allowance.
  const existing = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<{ id: string }>(`
      SELECT TOP 1 id FROM detailing_reports
      WHERE detailing_job_id = @job AND mobile_user_id = @user AND auto_claimed = 1
        AND failed_at IS NULL
    `);

  if (existing.recordset[0]) {
    await pool
      .request()
      .input('id', sql.NVarChar(100), existing.recordset[0].id)
      .input('rate', sql.Decimal(10, 2), perDetail)
      .query(`
        UPDATE detailing_reports
        SET number_of_detail = COALESCE(number_of_detail, 0) + 1,
            total_trip_allowance = COALESCE(total_trip_allowance, 0) + @rate
        WHERE id = @id
      `);
  } else {
    await pool
      .request()
      .input('id', sql.NVarChar(100), `drauto_${randomUUID()}`)
      .input('job', sql.NVarChar(100), jobId)
      .input('user', sql.NVarChar(100), mobileUserId)
      .input('veh', sql.NVarChar(50), vehicleNumber)
      .input('rate', sql.Decimal(10, 2), perDetail)
      .query(`
        INSERT INTO detailing_reports (
          id, detailing_job_id, mobile_user_id, vehicle_number,
          detail_date, number_of_detail, total_trip_allowance,
          auto_claimed, submitted_at
        ) VALUES (
          @id, @job, @user, @veh,
          CAST(GETDATE() AS DATE), 1, @rate,
          1, GETDATE()
        )
      `);
  }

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
      FROM detailing_reports
      WHERE detailing_job_id = @job AND mobile_user_id = @user AND auto_claimed = 1
        AND failed_at IS NULL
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
