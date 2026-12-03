// Failed-visit pay (spec 2026-09-29). A visit that fails half-way (customer
// cancelled) ends the CCR's form, so nothing was ever filed and the CCR earned
// nothing. When the failure is recorded (mobile Failed button or the planner
// FAILED tick) this files the pay for them:
//
//   • an auto report row flagged failed — the $2 per detail, plus the $12
//     major claim when the visit qualifies (5th+ visit, off-hours Start). It
//     shows in the Timesheet day receipt as FAILED; the CCR is paid unless the
//     CCE deducts it there (the CCE taps OK once reviewed);
//   • when the $12 applies, a PENDING claim under Incentives → CCR Claims.
//
// Best-effort contract: callers catch — a pay problem never fails the
// failure write itself.
import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { sgDateString } from '@/lib/sgTime';
import { allowedTier, TIER_AMOUNTS } from '@/lib/claimEligibility';
import { tripAllowanceTotal } from '@/lib/claims/tripAllowance';
import type { WorkshopFailure, WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { recordJobAction } from '@/server/detailing/jobActions';
import { loadJobTripId, recordSameTripZeroPay } from '@/server/sameTrip/follower';
import { evaluateVisit, loadDayVisits } from './visitDay';

export interface FailedVisit {
  jobId: string;
  seq: number | null;
  ccrEmail: string | null;
  ccrName: string | null;
  startedAt: string | null;
  failedAt: string;
  /** Who marked it failed, e.g. "Ravi Kumar (CCR)" / "Alice Tan (CCE)". */
  failedBy: string;
  reason: string | null;
}

/** PAID = $2 line filed; PAID_WITH_CLAIM = $2 + $12; SKIPPED = no account / already filed. */
export type FailedVisitOutcome = 'PAID' | 'PAID_WITH_CLAIM' | 'SKIPPED';

/** Failure entries this save added, keyed by visit seq (older entries are history). */
export function newFailureEntries(
  before: readonly WorkshopScopePair[],
  after: readonly WorkshopScopePair[],
): { seq: number | null; pair: WorkshopScopePair; failure: WorkshopFailure }[] {
  return after.flatMap((pair) => {
    const prev = before.find((p) => p.seq != null && p.seq === pair.seq);
    const known = prev?.failures?.length ?? 0;
    return (pair.failures ?? []).slice(known).map((failure) => ({ seq: pair.seq ?? null, pair, failure }));
  });
}

async function findMobileUser(
  email: string | null,
  name: string | null,
): Promise<{ id: string; email: string } | null> {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('email', sql.NVarChar(255), email || null)
    .input('name', sql.NVarChar(255), name?.trim() || null)
    .query<{ id: string; email: string }>(`
      SELECT TOP 1 id, email FROM mobile_users
      WHERE (@email IS NOT NULL AND LOWER(email) = @email)
         OR (@email IS NULL AND @name IS NOT NULL AND LOWER(full_name) = LOWER(@name))
    `);
  return res.recordset[0] ?? null;
}

async function loadRates(): Promise<{ perDetail: number; tierOne: number }> {
  const pool = await getPool();
  const res = await pool
    .request()
    .query<{ key_name: string; amount_sgd: number }>(
      "SELECT key_name, amount_sgd FROM fc_runner_rates WHERE key_name IN ('per_detail', 'major_tier_1') AND active = 1",
    );
  const rate = (key: string, fallback: number) => {
    const n = Number(res.recordset.find((r) => r.key_name === key)?.amount_sgd);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return { perDetail: rate('per_detail', 2), tierOne: rate('major_tier_1', TIER_AMOUNTS.claim12) };
}

/** Pending $12 claim for finance (one row per job + CCR, like every claim). */
async function upsertTierOneClaim(jobId: string, user: { id: string; email: string }, amount: number): Promise<boolean> {
  const pool = await getPool();
  const existing = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), user.id)
    .query<{ id: number; approval_status: string; major_claim_tier: string | null }>(
      `SELECT TOP 1 id, approval_status, major_claim_tier FROM fc_runner_submissions
       WHERE job_id = @job AND mobile_user_id = @user`,
    );
  const claim = existing.recordset[0];
  if (claim && (claim.approval_status !== 'PENDING' || claim.major_claim_tier)) return false;
  if (claim) {
    await pool
      .request()
      .input('id', sql.Int, claim.id)
      .input('tier', sql.VarChar(20), 'TIER_1')
      .input('amount', sql.Decimal(10, 2), amount)
      .query(`
        UPDATE fc_runner_submissions
        SET major_claim_tier = @tier, major_claim_amount = @amount,
            trip_allowance_total = COALESCE(trip_allowance_total, 0) + @amount
        WHERE id = @id AND approval_status = 'PENDING' AND major_claim_tier IS NULL
      `);
    return true;
  }
  await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), user.id)
    .input('email', sql.VarChar(255), user.email)
    .input('tier', sql.VarChar(20), 'TIER_1')
    .input('amount', sql.Decimal(10, 2), amount)
    .query(`
      INSERT INTO fc_runner_submissions (
        token, job_id, num_details, major_claim_tier, major_claim_amount, trip_allowance_total,
        ccr_email, mobile_user_id, source,
        veh_expense_declared, rpl_expense_declared, approval_status
      ) VALUES (
        NULL, @job, 0, @tier, @amount, @amount,
        @email, @user, 'AUTO',
        0, 0, 'PENDING'
      )
    `);
  return true;
}

export async function recordFailedVisit(v: FailedVisit): Promise<FailedVisitOutcome> {
  const pool = await getPool();
  const email = v.ccrEmail?.trim().toLowerCase() || '';
  const user = await findMobileUser(email || null, v.ccrName);
  if (!user) return 'SKIPPED';

  const failedAt = new Date(v.failedAt);
  // One pay row per failure — a replayed/duplicate failure write files nothing.
  const dup = await pool
    .request()
    .input('job', sql.NVarChar(100), v.jobId)
    .input('user', sql.NVarChar(100), user.id)
    .input('at', sql.DateTime2, failedAt)
    .query<{ id: string }>(`
      SELECT TOP 1 id FROM detailing_reports
      WHERE detailing_job_id = @job AND mobile_user_id = @user AND failed_at = @at
    `);
  if (dup.recordset[0]) return 'SKIPPED';

  // Same Trip: a failed later visit of a trip already paid that day files its
  // (dedupe-guarding) row at 0 details / $0 and never earns the $12 claim. A
  // linked failure is judged on the failure's own SGT day (a planner tick can
  // carry an older instant); unlinked jobs keep the pre-feature lookup.
  const tripId = await loadJobTripId(pool, v.jobId);
  const who = { email, name: v.ccrName };
  const visits = tripId && !Number.isNaN(failedAt.getTime())
    ? await loadDayVisits(pool, who, sgDateString(failedAt))
    : await loadDayVisits(pool, who);
  const facts = evaluateVisit(
    visits,
    { jobId: v.jobId, seq: v.seq, startedAt: v.startedAt, at: v.failedAt, ...(tripId ? { tripId } : {}) },
    'FAILED',
  );
  const follower = facts.sameTrip === true;
  const withClaim = allowedTier(facts) === 'claim12';
  const { perDetail, tierOne } = await loadRates();

  const job = await pool
    .request()
    .input('job', sql.NVarChar(100), v.jobId)
    .query<{ vehicle_number: string | null }>('SELECT vehicle_number FROM fc_detailing_jobs WHERE id = @job');
  await pool
    .request()
    .input('id', sql.NVarChar(100), `drfail_${randomUUID()}`)
    .input('job', sql.NVarChar(100), v.jobId)
    .input('user', sql.NVarChar(100), user.id)
    .input('veh', sql.NVarChar(50), job.recordset[0]?.vehicle_number ?? null)
    .input('day', sql.VarChar(10), sgDateString(failedAt))
    .input('major', sql.NVarChar(50), withClaim ? '12' : null)
    .input('details', sql.Int, follower ? 0 : 1)
    .input('total', sql.Decimal(10, 2), follower ? 0 : tripAllowanceTotal(1, withClaim ? tierOne : 0, perDetail))
    .input('at', sql.DateTime2, failedAt)
    .input('by', sql.NVarChar(255), v.failedBy.slice(0, 255))
    .input('reason', sql.NVarChar(400), v.reason?.slice(0, 400) ?? null)
    .query(`
      INSERT INTO detailing_reports (
        id, detailing_job_id, mobile_user_id, vehicle_number,
        detail_date, number_of_detail, major_job_claim, total_trip_allowance,
        auto_claimed, submitted_at, failed_at, failed_by, failure_reason
      ) VALUES (
        @id, @job, @user, @veh,
        CAST(@day AS DATE), @details, @major, @total,
        1, GETDATE(), @at, @by, @reason
      )
    `);

  if (follower) {
    recordSameTripZeroPay({ jobId: v.jobId, actorEmail: user.email, actorName: v.ccrName || user.email });
  }
  if (!withClaim) return 'PAID';
  const claimed = await upsertTierOneClaim(v.jobId, user, tierOne);
  if (claimed) {
    await recordJobAction({
      jobId: v.jobId,
      action: 'CLAIM_AUTO_FAILED',
      reason: `Failed visit — $${tierOne} major job claim added for ${v.ccrName || user.email}`,
      detail: `Job ${facts.ordinal} of the day`,
      actorEmail: user.email,
      actorName: v.ccrName || user.email,
    }).catch((err) => console.error('[failed visit] history row failed:', err));
  }
  return 'PAID_WITH_CLAIM';
}
