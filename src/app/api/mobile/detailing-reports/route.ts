import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { warnBlankRequired } from '@/server/formRules/warn';
import {
  OVERTIME_PAIR_MESSAGE,
  hasCompleteOvertimePair,
  toOvertimeColumns,
  type OvertimeColumns,
} from '@/lib/overtime';
import { overtimeShape } from '@/lib/overtimeSchema';
import { appendVisitPhotos, mergeChecklistPhotos, mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import { recordGeocodedPing } from '@/server/geocode';
import { accrueIncentiveForJob } from '@/server/incentives';
import { getDetailingLock } from '@/server/mobile/completionLock';
import { createDetailingReport, findDetailingReport, completeDetailingDispatch, type DetailingExecutor } from '@/server/mobile/detailingReportStore';
import { splitExpenseClaims, type FiledExpenseRow } from '@/server/mobile/expenseClaimSplit';
import { callerMayStartRecoveryJob } from '@/server/recoveries/recoveryStartGate';
import { resolveVisitEligibility } from '@/server/claims/visitEligibility';
import { enforceReportClaim } from '@/server/claims/enforceReportClaim';
import { recordJobAction } from '@/server/detailing/jobActions';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * POST /api/mobile/detailing-reports
 *
 * Driver-side submission for a detailing job. Mirrors the JotForm "Detailing
 * Sheet" shape — all 19 fields the dispatcher would otherwise paste into the
 * jotform URL. On success:
 *
 *   1. Inserts detailing_reports row keyed by mobile_user + (optional) client_id
 *      for offline-retry idempotency.
 *   2. Marks the corresponding fc_mobile_dispatches row COMPLETED so the card
 *      drops off the driver's queue after they pull-refresh.
 */

const optionalDateString = z
  .string()
  .trim()
  .min(1)
  .optional()
  .transform((v) => (v ? v : undefined));

const reportSchema = z.object({
  // Linkage
  detailingJobId: z.string().max(100).optional(),
  dispatchId: z.string().max(100).optional(),
  clientReportId: z.string().max(100).optional(),

  // Job identification
  detailNo: z.string().max(100).optional(),
  vehicleNumber: z.string().max(50).optional(),
  vehicleModel: z.string().max(255).optional(),
  addressOfDetail: z.string().max(500).optional(),
  // Single value ("Servicing") or CSV of multiple job types
  // ("Servicing,Detail Only") — stored as-is in purpose_of_detail.
  purposeOfDetail: z.string().max(255).optional(),
  jobPic: z.string().max(255).optional(),
  replacementVehicle: z.string().max(50).optional(),
  replacementVehicleModel: z.string().max(255).optional(),

  // Timing
  detailDate: optionalDateString,
  startTime: z.string().max(10).optional(),
  timeSlot: z.string().max(20).optional(),

  // People
  reference: z.string().max(255).optional(),
  userName: z.string().max(255).optional(),
  contactNumber: z.string().max(255).optional(),

  // Vehicle metadata
  obuNumber: z.string().max(100).optional(),
  fuelType: z.string().max(50).optional(),
  /** CCR-typed VEP numbers + the replacement's fleet fuel type. Stored only
   *  once scripts/add-report-vep-columns.ts has run (see hasVepColumns). */
  vepNumber: z.string().trim().max(50).optional(),
  replacementVepNumber: z.string().trim().max(50).optional(),
  replacementFuelType: z.string().max(50).optional(),
  company: z.string().max(255).optional(),

  // Claim / allowance
  numberOfDetail: z.number().int().min(1).max(20).optional(),
  majorJobClaim: z.string().max(50).optional(), // "12" | "25" | "40" | "12,25" etc.
  totalTripAllowance: z.number().int().min(0).max(10000).optional(),

  // Overtime — optional as a block; the hour count is derived server-side.
  ...overtimeShape,

  // Capture
  signatureUrl: z.string().max(500).optional(),
  remarks: z.string().max(2000).optional(),
  /** What was done on the job — mirrored onto fc_detailing_jobs.action_taken. */
  actionTaken: z.string().max(2000).optional(),

  // Photos already uploaded via /api/mobile/photos. App-relative upload paths
  // only — these render as <a href>/<img src> in the CCE dashboard, so
  // arbitrary URLs (javascript:, external hosts) would be stored XSS.
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),

  // Vehicle Checklist condition shots, categorized Front/Back/OBU. Same
  // /uploads/ path restriction; URLs also merged into photo_urls on the job.
  checklistPhotos: z
    .object({
      front: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
      back: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
      obu: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
      replacement: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
    })
    .optional(),

  // Vehicle expenses (Jotform "Vehicle Expense" table: Type, Amount,
  // Billable to Customer, CCR Claim + receipt photos). Amounts in SGD.
  vehicleExpenses: z
    .array(
      z.object({
        type: z.enum(['Petrol', 'EV Charging', 'ERP', 'Car Park', 'Car Wash', 'Taxi/Grab']),
        amount: z.number().positive().max(999_999),
        billableToCustomer: z.boolean(),
        ccrClaim: z.boolean(),
        photoUrls: z
          .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
          .max(10)
          .default([]),
        /** Which of the job's plates the bill was for, and that plate at filing time. */
        forVehicle: z.enum(['USER', 'REPLACEMENT']).optional(),
        vehicleNumber: z.string().trim().max(20).optional(),
      }),
    )
    .max(20)
    .optional(),
})
  // Half an overtime pair can't be costed — the form blocks it client-side too.
  .refine(hasCompleteOvertimePair, {
    message: OVERTIME_PAIR_MESSAGE,
    path: ['overtimeEnd'],
  });

/**
 * overtime_* columns, appended to the claim INSERT only when overtime was
 * declared — they exist from the add-overtime-columns migration onward, so a
 * claim without overtime still inserts on an un-migrated schema. Identifiers
 * are fixed literals here; every value is parameterised below.
 */
const OVERTIME_INSERT_COLUMNS =
  ', overtime_start, overtime_end, overtime_hours, overtime_reason';
const OVERTIME_INSERT_VALUES = ', @ot_start, @ot_end, @ot_hours, @ot_reason';
const OVERTIME_UPDATE_SETS =
  ', overtime_start = @ot_start, overtime_end = @ot_end, overtime_hours = @ot_hours, overtime_reason = @ot_reason';

/**
 * Mirror a mobile-origin detailing report into fc_runner_submissions as a
 * PENDING claim. Rates pulled from fc_runner_rates so amounts stay in sync
 * with runner-link submissions.
 *
 * ux_rs_job_user keeps exactly ONE claim row per (job, CCR), so the row is an
 * upsert over every report this CCR has filed on the job (-01, -02 visits):
 * details, trip allowance and major-job tiers are summed across those
 * reports — the same rule the AUTO path applies — and overtime comes from the
 * report being filed now. A PENDING row (a scope-completed AUTO claim, an
 * earlier visit, a reopen) is overwritten with these totals so the filed
 * tier reaches the Incentives ledger instead of being silently dropped. A
 * claim finance has already actioned is left untouched and logged; the
 * unique index rules out a second row.
 */
const VEP_COLUMNS = ['vep_number', 'replacement_vep_number', 'replacement_fuel_type'] as const;
let vepColumnsReady: boolean | null = null;

/** Test hook — the column check is cached per process. */
export function __resetVepColumnsCache(): void {
  vepColumnsReady = null;
}

/**
 * True once scripts/add-report-vep-columns.ts has run. Checked once per
 * process; while false the VEP / replacement-fuel keys are dropped from the
 * report so submissions keep filing.
 */
async function hasVepColumns(pool: DetailingExecutor): Promise<boolean> {
  if (vepColumnsReady != null) return vepColumnsReady;
  const res = await pool.request().query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sys.columns
     WHERE object_id = OBJECT_ID('detailing_reports')
       AND name IN ('vep_number', 'replacement_vep_number', 'replacement_fuel_type')`,
  );
  vepColumnsReady = Number(res.recordset[0]?.n ?? 0) === VEP_COLUMNS.length;
  if (!vepColumnsReady) {
    console.error(
      '[detailing-reports] VEP columns missing — run scripts/add-report-vep-columns.ts; VEP / replacement fuel type not stored',
    );
  }
  return vepColumnsReady;
}

async function insertMobileClaim(args: {
  jobId: string;
  mobileUserId: string;
  mobileUserEmail: string;
  overtime: OvertimeColumns | null;
  /** This visit's filed expense rows — CCR-claim rows split into user / replacement buckets. */
  expenses: FiledExpenseRow[] | undefined;
}, pool: DetailingExecutor) {

  const existing = await pool
    .request()
    .input('job_id', sql.NVarChar(100), args.jobId)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .query<{ id: number; approval_status: string | null }>(
      `SELECT TOP 1 id, approval_status FROM fc_runner_submissions
       WHERE job_id = @job_id AND mobile_user_id = @mobile_user_id`,
    );
  const claim = existing.recordset[0];
  if (claim && claim.approval_status !== 'PENDING') {
    console.error(
      `[detailing-reports] claim ${claim.id} for job ${args.jobId} / CCR ${args.mobileUserId} is already ${claim.approval_status}; filed figures not mirrored — finance must adjust manually`,
    );
    return;
  }

  const rates: Record<string, number> = {};
  const ratesResult = await pool.request().query<{ key_name: string; amount_sgd: number }>(
    'SELECT key_name, amount_sgd FROM fc_runner_rates WHERE active = 1',
  );
  for (const r of ratesResult.recordset) rates[r.key_name] = Number(r.amount_sgd);

  // Every report this CCR has filed on the job (the one being filed now is
  // already inserted). AUTO placeholder rows were deleted earlier in POST.
  const filed = await pool
    .request()
    .input('job_id', sql.NVarChar(100), args.jobId)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .query<{ number_of_detail: number | null; major_job_claim: string | null; total_trip_allowance: number | null }>(
      `SELECT number_of_detail, major_job_claim, total_trip_allowance
       FROM detailing_reports
       WHERE detailing_job_id = @job_id AND mobile_user_id = @mobile_user_id AND auto_claimed = 0`,
    );

  // Mobile sends majorJobClaim as a CSV of tier amounts ("12", "25", "40")
  // — CCE may tick MULTIPLE checkboxes. Sum each selected tier so the
  // additional major-job claim adds on top of the base trip allowance.
  let numDetails = 0;
  let majorAmount = 0;
  let tripTotal = 0;
  const tierSlugs: string[] = [];
  for (const r of filed.recordset) {
    numDetails += Number(r.number_of_detail ?? 0);
    const tier = sumTiers(r.major_job_claim, rates);
    majorAmount += tier.amount;
    if (tier.label) tierSlugs.push(tier.label);
    // Business rule 2026-08-18: the mobile form derives Total Trip Allowance
    // itself ($2 × details + tier) and stores it on the report, so the stored
    // total is already the FULL figure. Legacy rows without one compose it.
    tripTotal +=
      r.total_trip_allowance != null
        ? Number(r.total_trip_allowance)
        : Number(r.number_of_detail ?? 0) * (rates['per_detail'] ?? 0) + tier.amount;
  }
  majorAmount = Number(majorAmount.toFixed(2));
  tripTotal = Number(tripTotal.toFixed(2));
  // Audit label only (VarChar(20)); the $ figure above is authoritative.
  const majorTierLabel = tierSlugs.length > 0 ? [...new Set(tierSlugs)].join('+').slice(0, 20) : null;

  const ot = args.overtime;
  const request = pool
    .request()
    .input('job_id', sql.NVarChar(100), args.jobId)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .input('num_details', sql.Int, numDetails)
    .input('major_tier', sql.VarChar(20), majorTierLabel)
    .input('major_amount', sql.Decimal(12, 2), majorAmount > 0 ? majorAmount : null)
    .input('trip_total', sql.Decimal(12, 2), tripTotal)
    .input('ccr_email', sql.VarChar(255), args.mobileUserEmail)
    // Overtime is per filed report: nulls clear a stale earlier declaration.
    .input('ot_start', sql.VarChar(5), ot?.overtimeStart ?? null)
    .input('ot_end', sql.VarChar(5), ot?.overtimeEnd ?? null)
    .input('ot_hours', sql.Decimal(5, 1), ot?.overtimeHours ?? null)
    .input('ot_reason', sql.NVarChar(200), ot?.overtimeReason ?? null);
  // Expense split is per filed report too: nulls clear a stale declaration.
  const split = splitExpenseClaims(args.expenses);
  request
    .input('veh_decl', sql.Bit, split.veh.declared ? 1 : 0)
    .input('veh_amt', sql.Decimal(10, 2), split.veh.amount)
    .input('veh_rem', sql.NVarChar(1000), split.veh.remarks)
    .input('rpl_decl', sql.Bit, split.rpl.declared ? 1 : 0)
    .input('rpl_amt', sql.Decimal(10, 2), split.rpl.amount)
    .input('rpl_rem', sql.NVarChar(1000), split.rpl.remarks);

  if (claim) {
    const updated = await request.input('id', sql.Int, claim.id).query(`
      UPDATE fc_runner_submissions
      SET num_details = @num_details,
          major_claim_tier = @major_tier,
          major_claim_amount = @major_amount,
          trip_allowance_total = @trip_total,
          ccr_email = @ccr_email,
          veh_expense_declared = @veh_decl,
          veh_expense_amount = @veh_amt,
          veh_expense_remarks = @veh_rem,
          rpl_expense_declared = @rpl_decl,
          rpl_expense_amount = @rpl_amt,
          rpl_expense_remarks = @rpl_rem,
          source = 'MOBILE'${OVERTIME_UPDATE_SETS}
      WHERE id = @id AND approval_status = 'PENDING'
    `);
    if ((updated.rowsAffected[0] ?? 0) === 0) {
      console.error(
        `[detailing-reports] claim ${claim.id} for job ${args.jobId} was actioned mid-submit; filed figures not mirrored`,
      );
    }
    return;
  }

  await request.query(`
      INSERT INTO fc_runner_submissions (
        token, job_id, num_details,
        major_claim_tier, major_claim_amount, trip_allowance_total,
        ccr_email, mobile_user_id, source,
        veh_expense_declared, veh_expense_amount, veh_expense_remarks,
        rpl_expense_declared, rpl_expense_amount, rpl_expense_remarks,
        approval_status${OVERTIME_INSERT_COLUMNS}
      )
      VALUES (
        NULL, @job_id, @num_details,
        @major_tier, @major_amount, @trip_total,
        @ccr_email, @mobile_user_id, 'MOBILE',
        @veh_decl, @veh_amt, @veh_rem,
        @rpl_decl, @rpl_amt, @rpl_rem,
        'PENDING'${OVERTIME_INSERT_VALUES}
      )
    `);
}

/**
 * Accept ISO "YYYY-MM-DD", full ISO datetime, or "DD/MM/YYYY" (Singapore form
 * widget default). Returns null for anything that doesn't yield a valid Date so
 * mssql doesn't see a malformed string and throw SQL 241.
 */
function parseSafeDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // ISO short / ISO full
  const isoTry = new Date(trimmed);
  if (!isNaN(isoTry.getTime())) return isoTry;
  // DD/MM/YYYY → reconstruct
  const m = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, dd, mm, yyyy] = m;
    const d = new Date(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`);
    if (!isNaN(d.getTime())) return d;
  }
  return null;
}

/**
 * Sum every tier amount the CCE ticked. Each tier maps to a configurable rate
 * in fc_runner_rates (major_tier_1=12, major_tier_2=25, major_tier_3=40 by
 * default). Multiple selections add up — "12,25" → $37 added.
 *
 * Returns `{ amount, label }` where label is a CSV of tier slugs (e.g.
 * "TIER_1+TIER_2") for audit, or null if nothing selected.
 */
function sumTiers(
  raw: string | null,
  rates: Record<string, number>,
): { amount: number; label: string | null } {
  if (!raw) return { amount: 0, label: null };
  const amounts = raw
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (amounts.length === 0) return { amount: 0, label: null };

  const tierFor = (
    n: number,
  ): { key: string; slug: 'TIER_1' | 'TIER_2' | 'TIER_SRT' | 'TIER_3' } | null => {
    if (n >= 40) return { key: 'major_tier_3', slug: 'TIER_3' };
    // SRT-only tier ($32) on Recovery/Breakdown jobs — sits between tier 2
    // and 3. Missing rate row falls back to the sent amount below.
    if (n >= 32) return { key: 'major_tier_srt', slug: 'TIER_SRT' };
    if (n >= 25) return { key: 'major_tier_2', slug: 'TIER_2' };
    if (n >= 12) return { key: 'major_tier_1', slug: 'TIER_1' };
    return null;
  };

  let total = 0;
  const slugs: string[] = [];
  for (const n of amounts) {
    const t = tierFor(n);
    if (!t) continue;
    total += rates[t.key] ?? n;
    slugs.push(t.slug);
  }
  return {
    amount: Number(total.toFixed(2)),
    label: slugs.length > 0 ? slugs.join('+') : null,
  };
}

export async function POST(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const data = parsed.data;
    // Required-field rules are enforced on the phone; the server only logs a
    // blank so a queued offline submission is never stranded by a rule change.
    warnBlankRequired('mobile-detailing-job', data as unknown as Record<string, unknown>, data.detailingJobId ?? 'no-job');

    const transaction = new sql.Transaction(await getPool());
    await transaction.begin();
    let result: NextResponse;
    try {
      result = await submitReport(data, mobileUser, { request: () => new sql.Request(transaction) });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback().catch((rollbackError) => console.error('[detailing-reports] rollback failed:', rollbackError));
      throw error;
    }
    if (result.ok) {
      if (data.addressOfDetail) void recordGeocodedPing({ text: data.addressOfDetail, vehicle: data.vehicleNumber ?? null, jobId: data.detailingJobId ?? null })
        .catch((error) => console.error('[detailing-reports] geocode failed:', error));
      if (data.detailingJobId) await accrueIncentiveForJob({
        jobType: 'DETAILING', jobId: data.detailingJobId,
        completerName: mobileUser.fullName || mobileUser.email, role: 'ccr', sourceRef: data.detailingJobId,
      }).catch((error) => console.error('[detailing-reports] incentive accrual failed:', error));
    }
    return result;
  } catch (error) {
    console.error('[detailing-reports] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit detailing report' },
      { status: 500 },
    );
  }
}


const TIER_LABEL = { claim12: '$12', claim25: '$25', claim40: '$40' } as const;

/** Re-check the report's major-claim tier against the caller's visit. A report
 *  without a job cannot be placed in the day's visits, so its tier is dropped. */
async function applyClaimEligibility(
  data: z.infer<typeof reportSchema>,
  mobileUser: NonNullable<Awaited<ReturnType<typeof getMobileUserFromRequest>>>,
  pool: DetailingExecutor,
): Promise<z.infer<typeof reportSchema>> {
  if (!data.majorJobClaim?.trim()) return data;
  const eligibility = data.detailingJobId
    ? await resolveVisitEligibility(pool, data.detailingJobId, { email: mobileUser.email, name: mobileUser.fullName ?? null })
    : null;
  const result = enforceReportClaim(
    { majorJobClaim: data.majorJobClaim, totalTripAllowance: data.totalTripAllowance },
    eligibility?.allowed ?? null,
  );
  if (!result.adjustment) return data;
  const { from, to } = result.adjustment;
  if (data.detailingJobId) {
    // Best-effort History line so the CCE sees why the claim differs.
    recordJobAction({
      jobId: data.detailingJobId,
      action: 'CLAIM_TIER_ADJUSTED',
      reason: to
        ? `Major job claim ${TIER_LABEL[from]} lowered to ${TIER_LABEL[to]}`
        : `Major job claim ${TIER_LABEL[from]} removed`,
      detail: eligibility?.reason ?? `Visit ${eligibility?.facts.ordinal ?? '?'} of the day`,
      actorEmail: mobileUser.email,
      actorName: mobileUser.fullName || mobileUser.email,
    }).catch((err) => console.error('[detailing-reports] claim adjustment history failed:', err));
  }
  return { ...data, majorJobClaim: result.majorJobClaim, totalTripAllowance: result.totalTripAllowance };
}

async function submitReport(
  data: z.infer<typeof reportSchema>,
  mobileUser: NonNullable<Awaited<ReturnType<typeof getMobileUserFromRequest>>>,
  pool: DetailingExecutor,
): Promise<NextResponse> {
  // Serialize this caller's retries even across jobs and collation-equivalent
  // client IDs. The job lock protects visit JSON against other callers too.
  if (data.clientReportId) {
    const lock = await pool.request()
      .input('resource', sql.NVarChar(255), `detailing-report:${mobileUser.id}`)
      .query<{ result: number }>(`DECLARE @result int;
        EXEC @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;
        SELECT @result result;`);
    if (!lock.recordset[0] || lock.recordset[0].result < 0) throw new Error('Report submission is busy; retry');
  }
  if (data.detailingJobId) await pool.request().input('id', sql.NVarChar(100), data.detailingJobId)
    .query('SELECT id FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK) WHERE id = @id');
  // Idempotency — same clientReportId from this user → return existing row.
  // Re-derive jobCompleted from the job's CURRENT status so a retried
  // submit renders the same stays-open/completed outcome as the original.
  if (data.clientReportId) {
    const existing = await findDetailingReport(pool, mobileUser.id, data.clientReportId);
    if (existing) {
      if ((existing.detailingJobId ?? null) !== (data.detailingJobId ?? null)) {
        return NextResponse.json({ success: false, error: 'Report id belongs to another job' }, { status: 409 });
      }
      let jobCompleted = true;
      if (data.detailingJobId) {
        try {
          const cur = await pool.request()
            .input('jid', sql.NVarChar(100), data.detailingJobId)
            .query<{ status: string | null }>('SELECT status FROM fc_detailing_jobs WHERE id = @jid');
          jobCompleted = (cur.recordset[0]?.status ?? 'COMPLETED') === 'COMPLETED';
        } catch (statusErr) {
          console.error('[detailing-reports] dedupe status check failed:', statusErr);
          throw statusErr;
        }
      }
      return NextResponse.json({
        success: true,
        data: { id: existing.id, deduped: true, jobCompleted, scopeCompleted: !jobCompleted },
      });
    }
  }

  // Not a replay (the dedupe above already returned) — so this is a fresh
  // submit, and a finished job must not take one. Deliberately AFTER the
  // dedupe check: a queued offline retry carrying an already-accepted
  // clientReportId still gets its original success.
  if (data.detailingJobId) {
    const lock = await getDetailingLock(data.detailingJobId, mobileUser, pool);
    if (lock === 'NOT_FOUND') return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    if (lock.locked) {
      return NextResponse.json(
        { success: false, error: lock.reason, code: 'JOB_COMPLETED' },
        { status: 409 },
      );
    }

    // Same recovery-lane gate as start/check-in/save — offline Submit must
    // not complete a Recovery Form the Start route would 403.
    const startGate = await callerMayStartRecoveryJob(pool, data.detailingJobId, {
      id: mobileUser.id,
      email: mobileUser.email,
      fullName: mobileUser.fullName,
    });
    if (startGate.isRecoveryLane && !startGate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Only the assigned SRT can submit this job — open it to view, or wait for No. 1 to assign you',
        },
        { status: 403 },
      );
    }
  }

  // Additional Major Job Claim eligibility — keep, lower or drop the tier the
  // CCR sent; the report still files either way (spec 2026-09-29).
  data = await applyClaimEligibility(data, mobileUser, pool);

  // The filed form always wins over the scope-completed auto-claim: drop the
  // system-generated report rows (timesheet source) and the AUTO claim for
  // this job so the real figures replace them instead of stacking on top.
  if (data.detailingJobId) {
    try {
      await pool
        .request()
        .input('job', sql.NVarChar(100), data.detailingJobId)
        .input('user', sql.NVarChar(100), mobileUser.id)
        .query(`
          DELETE FROM detailing_reports
          WHERE detailing_job_id = @job AND mobile_user_id = @user AND auto_claimed = 1
            -- A failed visit's pay row is its own line, not a stand-in for this form.
            AND failed_at IS NULL;
          DELETE FROM fc_runner_submissions
          WHERE job_id = @job AND mobile_user_id = @user
            AND source = 'AUTO' AND approval_status = 'PENDING';
          -- Recovery-lane jobs: the RECOVERED press may have auto-claimed the
          -- linked case for this SRT — the filed Recoveries Form replaces it.
          DELETE br FROM breakdown_reports br
          INNER JOIN breakdown_cases bc ON bc.id = br.breakdown_case_id
          WHERE bc.source_detailing_job_id = @job
            AND br.mobile_user_id = @user AND br.auto_claimed = 1;
        `);
    } catch (autoErr) {
      console.error('[detailing-reports] auto-claim supersede failed:', autoErr);
      throw autoErr;
    }
  }

  // Derived once here: the claim mirror below reuses the same values.
  const overtime = toOvertimeColumns(data);

  const report = await createDetailingReport(pool, {
    data: {
      detailingJobId: data.detailingJobId,
      mobileUserId: mobileUser.id,
      clientReportId: data.clientReportId,
      detailNo: data.detailNo,
      vehicleNumber: data.vehicleNumber,
      vehicleModel: data.vehicleModel,
      addressOfDetail: data.addressOfDetail,
      purposeOfDetail: data.purposeOfDetail,
      jobPic: data.jobPic,
      replacementVehicle: data.replacementVehicle,
      replacementVehicleModel: data.replacementVehicleModel,
      detailDate: parseSafeDate(data.detailDate),
      startTime: data.startTime,
      timeSlot: data.timeSlot,
      reference: data.reference,
      userName: data.userName,
      contactNumber: data.contactNumber,
      obuNumber: data.obuNumber,
      fuelType: data.fuelType,
      company: data.company,
      numberOfDetail: data.numberOfDetail ?? 1,
      majorJobClaim: data.majorJobClaim,
      totalTripAllowance: data.totalTripAllowance,
      signatureUrl: data.signatureUrl,
      remarks: data.remarks,
      // Requires the add-overtime-columns migration; the fields are omitted
      // entirely when no overtime was declared.
      ...(overtime ?? {}),
      // Requires scripts/add-report-vep-columns.ts — dropped until it has run.
      ...((await hasVepColumns(pool))
        ? {
            ...(data.vepNumber ? { vepNumber: data.vepNumber } : {}),
            ...(data.replacementVepNumber ? { replacementVepNumber: data.replacementVepNumber } : {}),
            ...(data.replacementFuelType ? { replacementFuelType: data.replacementFuelType } : {}),
          }
        : {}),
      // Requires the add-vehicle-expenses-columns migration; the field is
      // omitted entirely when no expenses were declared.
      ...(data.vehicleExpenses && data.vehicleExpenses.length > 0
        ? { vehicleExpenses: JSON.stringify(data.vehicleExpenses) }
        : {}),
      photos: data.photoUrls && data.photoUrls.length > 0
        ? {
            create: data.photoUrls.map((url) => ({ url })),
          }
        : undefined,
    },
  });

  // Whole-job completion only when this CCR is the last outstanding one on a
  // multi-CCR dispatch. Defaults suit the legacy single-CCR path (no pairs).
  let jobCompleted = true;
  let scopeCompleted = false;

  // Mark dispatch COMPLETED so the card drops off the driver's queue.
  if (data.detailingJobId) {
    await completeDetailingDispatch(pool, data.detailingJobId, mobileUser.id);

    // Mirror report photos onto the planner row (append + dedupe into
    // fc_detailing_jobs.photo_urls) so the Command Center sees them, and
    // attribute them to the caller's current workshop visit (BEFORE the
    // completion pass below re-reads + rewrites the pairs JSON).
    if (data.photoUrls && data.photoUrls.length > 0) {
      await mergeDetailingJobPhotoUrls(data.detailingJobId, data.photoUrls, pool);
      await appendVisitPhotos(data.detailingJobId, mobileUser, data.photoUrls, pool);
    }

    // Vehicle Checklist shots: categorization in checklist_photos, URLs
    // also merged into photo_urls so grids/counts stay one source of truth.
    const checklist = data.checklistPhotos;
    const checklistUrls = checklist
      ? [...(checklist.front ?? []), ...(checklist.back ?? []), ...(checklist.obu ?? [])]
      : [];
    if (checklist && checklistUrls.length > 0) {
      await mergeChecklistPhotos(data.detailingJobId, checklist, pool);
      await mergeDetailingJobPhotoUrls(data.detailingJobId, checklistUrls, pool);
    }

    // Mirror declared expenses onto the job row (append — multi-CCR jobs
    // accumulate each visit's expenses). Best-effort: the column comes from
    // the add-vehicle-expenses-columns migration.
    if (data.vehicleExpenses && data.vehicleExpenses.length > 0) {
      try {
        const expPool = pool;
        const cur = await expPool
          .request()
          .input('id', sql.NVarChar(100), data.detailingJobId)
          .query<{ vehicle_expenses: string | null }>(
            'SELECT vehicle_expenses FROM fc_detailing_jobs WHERE id = @id',
          );
        let existing: unknown[] = [];
        try {
          const parsed = JSON.parse(cur.recordset[0]?.vehicle_expenses ?? '[]');
          if (Array.isArray(parsed)) existing = parsed;
        } catch {
          // Corrupt column JSON — start fresh rather than fail the report.
        }
        const declaredBy = mobileUser.fullName || mobileUser.email;
        const stamped = data.vehicleExpenses.map((e) => ({
          ...e,
          declaredBy,
          declaredAt: new Date().toISOString(),
        }));
        await expPool
          .request()
          .input('id', sql.NVarChar(100), data.detailingJobId)
          .input('exp', sql.NVarChar(sql.MAX), JSON.stringify([...existing, ...stamped]))
          .query('UPDATE fc_detailing_jobs SET vehicle_expenses = @exp WHERE id = @id');
      } catch (expErr) {
        console.error('[detailing-report] expense mirror failed:', expErr);
        throw expErr;
      }
    }

    // Action Taken → the job row (Command Center / Completed pages read it
    // from fc_detailing_jobs). Best-effort: the report is already filed.
    // Same executor as the rest of the submit — the job row is already
    // locked by this transaction, so a second connection would wait on it.
    if (data.actionTaken?.trim()) {
      try {
        await pool
          .request()
          .input('id', sql.NVarChar(100), data.detailingJobId)
          .input('at', sql.NVarChar(2000), data.actionTaken.trim())
          .query('UPDATE fc_detailing_jobs SET action_taken = @at, updated_at = GETDATE() WHERE id = @id');
      } catch (atErr) {
        console.error('[detailing-report] action_taken mirror failed:', atErr);
        throw atErr;
      }
    }


    // Load the workshop pairs to decide whether this submit completes the
    // whole job or only the submitting CCR's part. When several CCRs share a
    // job, whole-job completion must wait for the LAST outstanding CCR.
    const scopeRow = await pool
      .request()
      .input('id', sql.NVarChar(100), data.detailingJobId)
      .query<{ workshop_scopes: string | null }>(
        'SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
      );
    const pairs = normalizeWorkshopScopes(scopeRow.recordset[0]?.workshop_scopes ?? null);
    // Match on email (stable identity); fall back to name only for legacy
    // pairs that carry no ccrEmail.
    const meName = (mobileUser.fullName ?? '').trim().toLowerCase();
    const meEmail = (mobileUser.email ?? '').trim().toLowerCase();
    const isMine = (p: WorkshopScopePair): boolean => {
      const pe = (p.ccrEmail ?? '').trim().toLowerCase();
      if (pe) return meEmail !== '' && pe === meEmail;
      return meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
    };
    const myPairs = pairs.filter(isMine);
    // A pair still outstanding for another CCR blocks whole-job completion. A
    // failed (unsuccessful) or already-completed pair is NOT outstanding.
    const otherOutstanding = pairs.filter((p) => {
      if (isMine(p)) return false;
      const hasAssignee = (p.ccrEmail ?? '').trim() !== '' || (p.ccr ?? '').trim() !== '';
      return hasAssignee && p.completed !== true && p.unsuccessful !== true;
    });

    // Flip the detailing job to COMPLETED so the planner row + completed list
    // update, stamping the submitting CCR/SRT as the actual completer. Also
    // close out runner_status (set to IN_PROGRESS at mobile check-in) so the
    // CCR/SRT column matches web runner completion (DELIVERED).
    const runFullCompletion = async () => {
      const result = await pool
        .request()
        .input('id', sql.NVarChar(100), data.detailingJobId)
        .input('completed_by', sql.NVarChar(255), mobileUser.fullName || mobileUser.email)
        .query(`
          UPDATE fc_detailing_jobs
          SET status = 'COMPLETED',
              runner_status = 'DELIVERED',
              task_status = 'DONE',
              completed_by = @completed_by,
              updated_at = GETDATE()
          WHERE id = @id AND (status IS NULL OR status IN ('PENDING', 'IN_PROGRESS', 'WORKSHOP', 'READY_RETURN'))
        `);
      if (result.rowsAffected[0] !== 1) throw new Error('Job changed before completion; retry');
    };

    if (pairs.length === 0 || myPairs.length === 0) {
      // Legacy single-CCR / whole-job dispatch — complete the whole job.
      await runFullCompletion();
    } else {
      // Multi-CCR: mark only this CCR's pairs completed in the JSON. The
      // legacy mirror columns derive from workshop/scope text only, so they
      // stay untouched here.
      // The retained job lock serializes the read-modify-write of visit JSON.
      scopeCompleted = true;
      const submitIso = new Date().toISOString();
      const next = pairs.map((p) =>
        isMine(p)
          ? { ...p, completed: true, ...(p.completed ? {} : { completedAt: submitIso }) }
          : p,
      );
      await pool
        .request()
        .input('id', sql.NVarChar(100), data.detailingJobId)
        .input('ws', sql.NVarChar(sql.MAX), JSON.stringify(next))
        .query(
          'UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id',
        );
      if (otherOutstanding.length === 0) {
        // This CCR was the last one outstanding — complete the whole job.
        await runFullCompletion();
      } else {
        // Others still working — job stays open at WORKSHOP: this CCR's
        // visit is done and the vehicle waits for the next scope. Guarded
        // so a manual/terminal status is never overwritten.
        jobCompleted = false;
        await pool
          .request()
          .input('id', sql.NVarChar(100), data.detailingJobId)
          .query(`
            UPDATE fc_detailing_jobs
            SET status = 'WORKSHOP', updated_at = GETDATE()
            WHERE id = @id AND (status IS NULL OR status IN ('PENDING', 'IN_PROGRESS'))
          `);
      }
    }

    // If the report carries any claim or trip-allowance signal, create a
    // PENDING entry in fc_runner_submissions so it surfaces under
    // Incentives → Runner Claims for finance approval.
    const hasClaim =
      (data.numberOfDetail ?? 0) > 0 ||
      !!data.majorJobClaim ||
      (data.totalTripAllowance ?? 0) > 0 ||
      overtime != null ||
      (data.vehicleExpenses ?? []).some((e) => e.ccrClaim);
    if (hasClaim) {
      await insertMobileClaim({
        jobId: data.detailingJobId,
        mobileUserId: mobileUser.id,
        mobileUserEmail: mobileUser.email,
        overtime,
        expenses: data.vehicleExpenses,
      }, pool);
    }

    // Vehicle expenses are per-visit: this visit's rows are now in the
    // report + mirrored onto the job, so drop them from the saved draft.
    // Otherwise the next visit on the same job (-02 after -01) prefills the
    // previous visit's expenses. Best-effort — never fails the submit.
    try {
      const draftRow = await pool
        .request()
        .input('id', sql.NVarChar(100), data.detailingJobId)
        .query<{ mobile_draft: string | null }>(
          'SELECT mobile_draft FROM fc_detailing_jobs WHERE id = @id',
        );
      const rawDraft = draftRow.recordset[0]?.mobile_draft;
      if (rawDraft) {
        const draft = JSON.parse(rawDraft) as Record<string, unknown>;
        if ('expensesJson' in draft) {
          delete draft.expensesJson;
          await pool
            .request()
            .input('id', sql.NVarChar(100), data.detailingJobId)
            .input('draft', sql.NVarChar(sql.MAX), JSON.stringify(draft))
            .query('UPDATE fc_detailing_jobs SET mobile_draft = @draft WHERE id = @id');
        }
      }
    } catch (draftErr) {
      console.error('[detailing-reports] draft expense reset failed:', draftErr);
      throw draftErr;
    }
  }

  return NextResponse.json({ success: true, data: { id: report.id, jobCompleted, scopeCompleted } });
}
