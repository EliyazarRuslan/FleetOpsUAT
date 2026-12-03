import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { sumTiers } from '@/lib/majorJobClaim';
import { tripAllowanceTotal } from '@/lib/claims/tripAllowance';
import { accrueIncentiveForJob } from '@/server/incentives';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import { isSameTripFollower, recordSameTripZeroPay } from '@/server/sameTrip/follower';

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
  const configuredPerDetail = Number(rateResult.recordset[0]?.amount_sgd ?? 0);

  // Same Trip: a later visit of a trip already paid today still gets its one
  // auto row (the per-visit guards above depend on it) but at 0 details / $0.
  const follower = await isSameTripFollower(pool, {
    jobId,
    who: { email: args.email, name: args.fullName },
    seq: visitSeq,
    startedAt: null,
    outcome: 'COMPLETED',
  });
  const perDetail = follower ? 0 : configuredPerDetail;
  const detailCount = follower ? 0 : 1;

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
    .input('details', sql.Int, detailCount)
    .input('seq', sql.Int, visitSeq)
    .query(`
      INSERT INTO detailing_reports (
        id, detailing_job_id, mobile_user_id, vehicle_number,
        detail_date, number_of_detail, total_trip_allowance,
        auto_claimed, submitted_at, visit_seq
      ) VALUES (
        @id, @job, @user, @veh,
        CAST(GETDATE() AS DATE), @details, @rate,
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

  if (follower) {
    recordSameTripZeroPay({ jobId, actorEmail: args.email, actorName: args.fullName || args.email });
    // Trip pays once: the follower job earns no per-job incentive either.
    return;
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

/**
 * Write the form's Additional Major Job Claim (and/or No. of Detail) onto the
 * visit that was just completed. Completed Job / Return auto-claim 1 × $2;
 * the selected tier and a No. of Detail greater than 1 used to stay on the
 * form after the visit locked. Idempotent — a second call does not add the
 * tier again. Skips claims finance has already actioned.
 */
export async function stampMajorJobClaim(args: {
  jobId: string;
  mobileUserId: string;
  email: string;
  majorJobClaim?: string;
  numberOfDetail?: number;
  /** Stable pair seq of the visit being completed; picks that visit's own row. Null/omitted keeps the legacy "latest row" pick. */
  visitSeq?: number | null;
}): Promise<void> {
  const pool = await getPool();
  const rates: Record<string, number> = {};
  const ratesResult = await pool.request().query<{ key_name: string; amount_sgd: number }>(
    'SELECT key_name, amount_sgd FROM fc_runner_rates WHERE active = 1',
  );
  for (const r of ratesResult.recordset) rates[r.key_name] = Number(r.amount_sgd);
  const tier = sumTiers(args.majorJobClaim, rates);
  const details = args.numberOfDetail && args.numberOfDetail > 0 ? args.numberOfDetail : null;
  if (tier.amount <= 0 && details == null) return;

  const perDetail = rates['per_detail'] ?? 2;

  const claim = await pool
    .request()
    .input('job', sql.NVarChar(100), args.jobId)
    .input('user', sql.NVarChar(100), args.mobileUserId)
    .query<{
      id: number;
      approval_status: string | null;
      major_claim_amount: number | null;
      trip_allowance_total: number | null;
      num_details: number | null;
    }>(`
      SELECT TOP 1 id, approval_status, major_claim_amount, trip_allowance_total, num_details
      FROM fc_runner_submissions
      WHERE job_id = @job AND mobile_user_id = @user
    `);
  const existing = claim.recordset[0];
  if (existing && existing.approval_status !== 'PENDING') return;
  if (existing && Number(existing.major_claim_amount ?? 0) > 0) return;

  // With a seq, only that visit's own effective (non-superseded, non-failed)
  // row is stamped — never an older visit's row on the same job.
  const visitScoped = args.visitSeq != null && (await hasAmendmentSchema(pool));
  const visitFilter = visitScoped
    ? `AND ${effectiveReportPredicate('dr')} AND dr.failed_at IS NULL
       AND ((@seq IS NULL AND dr.visit_seq IS NULL) OR dr.visit_seq = @seq)`
    : '';
  const reportReq = pool
    .request()
    .input('job', sql.NVarChar(100), args.jobId)
    .input('user', sql.NVarChar(100), args.mobileUserId);
  if (visitScoped) reportReq.input('seq', sql.Int, args.visitSeq ?? null);
  const report = await reportReq
    .query<{
      id: string;
      major_job_claim: string | null;
      total_trip_allowance: number | null;
      number_of_detail: number | null;
    }>(`
      SELECT TOP 1 id, major_job_claim, total_trip_allowance, number_of_detail
      FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job AND dr.mobile_user_id = @user ${visitFilter}
      ORDER BY CASE WHEN auto_claimed = 1 THEN 0 ELSE 1 END, submitted_at DESC
    `);
  const row = report.recordset[0];
  if (!row) return;
  // Same Trip follower: its auto row (or form report) was filed at 0 details /
  // $0 — no tier, no detail raise on top of it.
  if (row.number_of_detail === 0) return;

  // No. of Detail only (no major-job tier) — Completed Job otherwise leaves
  // the auto row at 1 × $2 even when the form showed 3 / $6.
  if (tier.amount <= 0) {
    if (details == null) return;
    await pool
      .request()
      .input('id', sql.NVarChar(100), row.id)
      .input('details', sql.Int, details)
      .input('trip', sql.Decimal(12, 2), details * perDetail)
      .query(`
        UPDATE detailing_reports
        SET number_of_detail = @details,
            total_trip_allowance = @trip
        WHERE id = @id
          AND @details > COALESCE(number_of_detail, 0)
          AND (major_job_claim IS NULL OR LTRIM(RTRIM(major_job_claim)) = '')
      `);
    if (existing) {
      await pool
        .request()
        .input('id', sql.Int, existing.id)
        .input('details', sql.Int, details)
        .input('trip', sql.Decimal(12, 2), details * perDetail)
        .query(`
          UPDATE fc_runner_submissions
          SET num_details = @details,
              trip_allowance_total = @trip
          WHERE id = @id AND approval_status = 'PENDING'
            AND @details > COALESCE(num_details, 0)
            AND (major_claim_amount IS NULL OR major_claim_amount = 0)
        `);
    }
    return;
  }

  if (row.major_job_claim && row.major_job_claim.trim() !== '') return;

  // The tier pays flat and replaces the per-detail base (tripAllowanceTotal);
  // the claim row moves by the same delta as this visit's report.
  const reportTrip = tripAllowanceTotal(details ?? Number(row.number_of_detail ?? 1), tier.amount, perDetail);
  const tripDelta = reportTrip - Number(row.total_trip_allowance ?? 0);
  await pool
    .request()
    .input('id', sql.NVarChar(100), row.id)
    .input('major', sql.NVarChar(50), args.majorJobClaim)
    .input('trip', sql.Decimal(12, 2), reportTrip)
    .input('details', sql.Int, details)
    .query(`
      UPDATE detailing_reports
      SET major_job_claim = @major,
          total_trip_allowance = @trip,
          number_of_detail = CASE
            WHEN @details IS NOT NULL AND @details > COALESCE(number_of_detail, 0) THEN @details
            ELSE number_of_detail
          END
      WHERE id = @id
        AND (major_job_claim IS NULL OR LTRIM(RTRIM(major_job_claim)) = '')
    `);

  const tierLabel = tier.label ? tier.label.slice(0, 20) : null;
  if (!existing) {
    await pool
      .request()
      .input('job', sql.NVarChar(100), args.jobId)
      .input('user', sql.NVarChar(100), args.mobileUserId)
      .input('email', sql.VarChar(255), args.email)
      .input('num', sql.Int, details ?? Number(row.number_of_detail ?? 1))
      .input('total', sql.Decimal(12, 2), reportTrip)
      .input('tier', sql.VarChar(20), tierLabel)
      .input('amount', sql.Decimal(12, 2), tier.amount)
      .query(`
        INSERT INTO fc_runner_submissions (
          token, job_id, num_details, major_claim_tier, major_claim_amount, trip_allowance_total,
          ccr_email, mobile_user_id, source,
          veh_expense_declared, rpl_expense_declared, approval_status
        ) VALUES (
          NULL, @job, @num, @tier, @amount, @total,
          @email, @user, 'AUTO',
          0, 0, 'PENDING'
        )
      `);
    return;
  }

  await pool
    .request()
    .input('id', sql.Int, existing.id)
    .input('tier', sql.VarChar(20), tierLabel)
    .input('amount', sql.Decimal(12, 2), tier.amount)
    .input('delta', sql.Decimal(12, 2), tripDelta)
    .input('details', sql.Int, details)
    .query(`
      UPDATE fc_runner_submissions
      SET major_claim_tier = @tier,
          major_claim_amount = @amount,
          trip_allowance_total = CASE
            WHEN COALESCE(trip_allowance_total, 0) + @delta < 0 THEN 0
            ELSE COALESCE(trip_allowance_total, 0) + @delta
          END,
          num_details = CASE
            WHEN @details IS NOT NULL AND @details > COALESCE(num_details, 0) THEN @details
            ELSE num_details
          END
      WHERE id = @id AND approval_status = 'PENDING'
        AND (major_claim_amount IS NULL OR major_claim_amount = 0)
    `);
}
