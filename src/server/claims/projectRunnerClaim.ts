import { sql } from '@/lib/db';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import { tripAllowanceTotal } from '@/lib/claims/tripAllowance';
import { sumTiers } from './tiers';

/** Anything with an mssql `request()` — a pool or a `{ request: () => new sql.Request(tx) }` wrapper. */
export interface ClaimExecutor {
  request(): sql.Request;
}

export interface ClaimTotals {
  numDetails: number;
  majorAmount: number;
  majorTierLabel: string | null;
  tripTotal: number;
  reportIds: string[];
  amendmentCount: number;
}

type ReportRow = {
  id: string;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | null;
  supersedes_report_id?: string | null;
  /** Visit this row pays for (pair seq); null on legacy rows and pre-migration schemas. */
  visit_seq?: number | null;
  submitted_at?: Date | string | null;
};

type ClaimRow = {
  id: number;
  approval_status: string | null;
  num_details: number | null;
  trip_allowance_total: number | null;
};

/** Money is DECIMAL(12,2) SGD — round to cents, never work in cents. */
export const round2 = (n: number): number => Number(n.toFixed(2));

const STATUS_CHANGED = 'projectRunnerClaim: claim status changed mid-amendment';

/** Legacy rows carry a NULL approval_status; finance treats them as PENDING. */
const effectiveStatus = (claim: ClaimRow): string => claim.approval_status ?? 'PENDING';

/** The claim row is locked by findClaim; a zero-row UPDATE still means someone actioned it first. */
function assertRowTouched(result: { rowsAffected: number[] }): void {
  if ((result.rowsAffected[0] ?? 0) === 0) throw new Error(STATUS_CHANGED);
}

/** Active rate card as key_name → amount_sgd. */
export async function loadRates(executor: ClaimExecutor): Promise<Record<string, number>> {
  const r = await executor
    .request()
    .query<{ key_name: string; amount_sgd: number }>(
      'SELECT key_name, amount_sgd FROM fc_runner_rates WHERE active = 1',
    );
  return Object.fromEntries(r.recordset.map((row) => [row.key_name, Number(row.amount_sgd)]));
}

type ReportKind = 'real' | 'auto' | 'failed';

const KIND_PREDICATE: Record<ReportKind, string> = {
  real: 'dr.auto_claimed = 0 AND dr.failed_at IS NULL',
  auto: 'dr.auto_claimed = 1 AND dr.failed_at IS NULL',
  failed: 'dr.auto_claimed = 1 AND dr.failed_at IS NOT NULL',
};

export interface ClaimTotalsOptions {
  /**
   * True until scripts/add-claim-amendments.ts has run: the effective-report
   * predicate and the supersedes column do not exist yet, so every row counts
   * and amendmentCount is 0. Identifiers are fixed literals either way.
   */
  legacySchema?: boolean;
  /** Rate card already loaded by the caller (one SELECT per transaction). */
  rates?: Record<string, number>;
}

/** Amendment-migration columns (scripts/add-claim-amendments.ts). Fixed literals. */
const AMENDMENT_COLUMNS = ', dr.supersedes_report_id, dr.visit_seq';

async function loadEffective(
  executor: ClaimExecutor,
  jobId: string,
  mobileUserId: string,
  kind: ReportKind,
  opts: ClaimTotalsOptions,
): Promise<ReportRow[]> {
  const amendmentColumns = opts.legacySchema ? '' : AMENDMENT_COLUMNS;
  const effective = opts.legacySchema ? '' : `AND ${effectiveReportPredicate('dr')}`;
  const r = await executor
    .request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('mobile_user_id', sql.NVarChar(100), mobileUserId)
    .query<ReportRow>(`
      SELECT dr.id, dr.number_of_detail, dr.major_job_claim, dr.total_trip_allowance, dr.submitted_at${amendmentColumns}
      FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job_id AND dr.mobile_user_id = @mobile_user_id
        AND ${KIND_PREDICATE[kind]}
        ${effective}
      ORDER BY dr.submitted_at, dr.id
    `);
  return r.recordset;
}

const NO_VISIT_KEY = '__none__';

const visitKey = (r: ReportRow): string => (r.visit_seq == null ? NO_VISIT_KEY : String(r.visit_seq));

const submittedMs = (r: ReportRow): number => {
  if (r.submitted_at == null) return 0;
  const t = new Date(r.submitted_at).getTime();
  return Number.isNaN(t) ? 0 : t;
};

const bySubmittedThenId = (a: ReportRow, b: ReportRow): number =>
  submittedMs(a) - submittedMs(b) || String(a.id ?? '').localeCompare(String(b.id ?? ''));

/**
 * Per-visit merge: for each visit_seq a filed (real) row beats the auto row
 * autoClaim wrote for the same visit; a visit that only has an auto row still
 * counts. Rows without a seq share one bucket, so legacy data (no visit_seq
 * anywhere) keeps the old rule — real rows win wholesale.
 */
function mergeByVisit(real: ReportRow[], auto: ReportRow[]): ReportRow[] {
  const filedVisits = new Set(real.map(visitKey));
  const autoOnly = auto.filter((r) => !filedVisits.has(visitKey(r)));
  return [...real, ...autoOnly].sort(bySubmittedThenId);
}

/**
 * Totals for the CCR's claim on a job from the effective reports, merged
 * per visit (see mergeByVisit): a filed report replaces the auto-claimed
 * row of its own visit only, so visit 1 filed + visit 2 auto-claimed pays
 * both.
 *
 * Failed visits (auto rows with failed_at) ride on the SAME claim row the
 * way failedVisitClaim.upsertTierOneClaim writes them: only the $12 TIER_1
 * money (the row's major_job_claim via fc_runner_rates.major_tier_1) is
 * added to majorAmount and tripTotal, at most once per claim and only when
 * no real report already carries a tier, and TIER_1 joins the label. Every failed row id still lands in reportIds. Their $2
 * per-detail line is paid through the Timesheet day receipt, so neither
 * number_of_detail nor total_trip_allowance of a failed row counts here.
 */
/**
 * Number of amendment hops on this (job, CCR): every superseded row is one
 * hop, whatever its kind. Counting effective rows would always give 1 because
 * only the newest revision stays effective.
 */
async function countAmendmentHops(
  executor: ClaimExecutor,
  jobId: string,
  mobileUserId: string,
  opts: ClaimTotalsOptions,
): Promise<number> {
  if (opts.legacySchema) return 0;
  const r = await executor
    .request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('mobile_user_id', sql.NVarChar(100), mobileUserId)
    .query<{ n: number }>(`
      SELECT COUNT(*) AS n FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job_id AND dr.mobile_user_id = @mobile_user_id
        AND dr.superseded_at IS NOT NULL
    `);
  return Number(r.recordset[0]?.n ?? 0);
}

export async function computeClaimTotals(
  executor: ClaimExecutor,
  args: { jobId: string; mobileUserId: string },
  opts: ClaimTotalsOptions = {},
): Promise<ClaimTotals> {
  // Sequential on purpose: the executor may be an sql.Transaction (one
  // connection) and mssql/tedious cannot run concurrent requests on it.
  const rates = opts.rates ?? (await loadRates(executor));
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const real = await loadEffective(executor, args.jobId, args.mobileUserId, 'real', opts);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const auto = await loadEffective(executor, args.jobId, args.mobileUserId, 'auto', opts);
  const rows = mergeByVisit(real, auto);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const failed = await loadEffective(executor, args.jobId, args.mobileUserId, 'failed', opts);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const amendmentCount = await countAmendmentHops(executor, args.jobId, args.mobileUserId, opts);

  let numDetails = 0;
  let majorAmount = 0;
  let tripTotal = 0;
  const tierSlugs: string[] = [];
  for (const r of rows) {
    const details = Number(r.number_of_detail ?? 0);
    const tier = sumTiers(r.major_job_claim, rates);
    numDetails += details;
    majorAmount += tier.amount;
    if (tier.label) tierSlugs.push(tier.label);
    // The mobile form stores the FULL trip allowance (tier flat, else $2 ×
    // details); legacy rows without one compose it the same way.
    tripTotal +=
      r.total_trip_allowance != null
        ? Number(r.total_trip_allowance)
        : tripAllowanceTotal(details, tier.amount, rates['per_detail'] ?? 0);
  }
  // Cap: mirrors upsertTierOneClaim — it returns false once major_claim_tier
  // is set, so the failed-visit $12 is added only when no real/auto row
  // contributed a tier, and at most once per claim row (first qualifying
  // failed visit by submitted_at, id); per-visit pay would be a Finance rule change.
  const failedTier = tierSlugs.length === 0 ? failed.find((r) => r.major_job_claim) : undefined;
  if (failedTier) {
    const tier = sumTiers(failedTier.major_job_claim, rates);
    majorAmount += tier.amount;
    tripTotal += tier.amount;
    if (tier.label) tierSlugs.push(tier.label);
  }
  return {
    numDetails,
    majorAmount: round2(majorAmount),
    // Audit label only (VarChar(20)); the $ figure is authoritative.
    majorTierLabel: tierSlugs.length > 0 ? [...new Set(tierSlugs)].join('+').slice(0, 20) : null,
    tripTotal: round2(tripTotal),
    reportIds: [...rows, ...failed].map((r) => r.id),
    amendmentCount,
  };
}

export type ProjectionOutcome = {
  outcome: 'updated' | 'reopened' | 'inserted' | 'delta';
  claimId: number;
};

type ProjectionArgs = {
  jobId: string;
  mobileUserId: string;
  ccrEmail: string;
  reason: string;
  reportId: string;
};

async function findClaim(executor: ClaimExecutor, args: ProjectionArgs): Promise<ClaimRow | undefined> {
  const r = await executor
    .request()
    .input('job_id', sql.NVarChar(100), args.jobId)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .query<ClaimRow>(
      `SELECT TOP 1 id, approval_status, num_details, trip_allowance_total
       FROM fc_runner_submissions WITH (UPDLOCK, ROWLOCK)
       WHERE job_id = @job_id AND mobile_user_id = @mobile_user_id`,
    );
  return r.recordset[0];
}

/** Column list mirrors insertMobileClaim in the mobile detailing-reports route. */
async function insertClaim(
  executor: ClaimExecutor,
  args: ProjectionArgs,
  totals: ClaimTotals,
  derived: string,
): Promise<number> {
  const ins = await executor
    .request()
    .input('job_id', sql.NVarChar(100), args.jobId)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .input('ccr_email', sql.VarChar(255), args.ccrEmail)
    .input('num_details', sql.Int, totals.numDetails)
    .input('major_tier', sql.VarChar(20), totals.majorTierLabel)
    .input('major_amount', sql.Decimal(12, 2), totals.majorAmount > 0 ? totals.majorAmount : null)
    .input('trip_total', sql.Decimal(12, 2), totals.tripTotal)
    .input('derived', sql.NVarChar(400), derived)
    .input('amendment_count', sql.Int, totals.amendmentCount)
    .query<{ id: number }>(`
      INSERT INTO fc_runner_submissions (
        token, job_id, num_details, major_claim_tier, major_claim_amount, trip_allowance_total,
        ccr_email, mobile_user_id, source, veh_expense_declared, rpl_expense_declared,
        approval_status, derived_from_report_ids, projected_at, amendment_count
      )
      OUTPUT INSERTED.id
      VALUES (
        NULL, @job_id, @num_details, @major_tier, @major_amount, @trip_total,
        @ccr_email, @mobile_user_id, 'MOBILE', 0, 0,
        'PENDING', @derived, GETDATE(), @amendment_count
      )
    `);
  const id = ins.recordset[0]?.id;
  if (id == null) throw new Error('projectRunnerClaim: INSERT returned no id');
  return id;
}

/** Money finance has already signed off: the frozen row plus every APPROVED delta. */
async function approvedBaseline(
  executor: ClaimExecutor,
  claim: ClaimRow,
): Promise<{ details: number; amount: number }> {
  const r = await executor
    .request()
    .input('submission_id', sql.Int, claim.id)
    .query<{ details: number; amount: number }>(`
      SELECT COALESCE(SUM(details_delta), 0) AS details, COALESCE(SUM(amount_delta), 0) AS amount
      FROM fc_runner_submission_deltas
      WHERE submission_id = @submission_id AND approval_status = 'APPROVED'
    `);
  const sum = r.recordset[0];
  return {
    details: Number(claim.num_details ?? 0) + Number(sum?.details ?? 0),
    amount: round2(Number(claim.trip_allowance_total ?? 0) + Number(sum?.amount ?? 0)),
  };
}

/** Only one PENDING delta may stand per claim: earlier unreviewed ones are voided. */
async function voidPendingDeltas(executor: ClaimExecutor, claim: ClaimRow): Promise<void> {
  await executor
    .request()
    .input('submission_id', sql.Int, claim.id)
    .query(`
      UPDATE fc_runner_submission_deltas
      SET approval_status = 'REJECTED', rejection_reason = 'Superseded by a later amendment'
      WHERE submission_id = @submission_id AND approval_status = 'PENDING'
    `);
}

async function insertDelta(
  executor: ClaimExecutor,
  args: ProjectionArgs,
  claim: ClaimRow,
  delta: { details: number; amount: number },
): Promise<void> {
  await executor
    .request()
    .input('submission_id', sql.Int, claim.id)
    .input('report_id', sql.NVarChar(100), args.reportId)
    .input('details_delta', sql.Int, delta.details)
    .input('amount_delta', sql.Decimal(12, 2), delta.amount)
    .input('reason', sql.NVarChar(500), args.reason)
    .query(`
      INSERT INTO fc_runner_submission_deltas (submission_id, report_id, details_delta, amount_delta, reason, approval_status)
      VALUES (@submission_id, @report_id, @details_delta, @amount_delta, @reason, 'PENDING')
    `);
}

/**
 * APPROVED claim: the row is frozen; one net PENDING delta carries the
 * difference between the effective reports and the money already approved
 * (row + APPROVED deltas). Stale PENDING deltas are voided first so a
 * reviewer never sees two top-ups for the same claim; a zero net difference
 * leaves no delta at all.
 */
async function writeDelta(
  executor: ClaimExecutor,
  args: ProjectionArgs,
  claim: ClaimRow,
  totals: ClaimTotals,
  derived: string,
): Promise<void> {
  const baseline = await approvedBaseline(executor, claim);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  await voidPendingDeltas(executor, claim);
  const delta = { details: totals.numDetails - baseline.details, amount: round2(totals.tripTotal - baseline.amount) };
  if (delta.details !== 0 || delta.amount !== 0) await insertDelta(executor, args, claim, delta);
  const bumped = await executor
    .request()
    .input('id', sql.Int, claim.id)
    .input('amendment_count', sql.Int, totals.amendmentCount)
    .input('derived', sql.NVarChar(400), derived)
    .query(`
      UPDATE fc_runner_submissions
      SET amendment_count = @amendment_count, derived_from_report_ids = @derived, projected_at = GETDATE()
      WHERE id = @id AND approval_status = 'APPROVED'
    `);
  assertRowTouched(bumped);
}

async function rewriteClaim(
  executor: ClaimExecutor,
  args: ProjectionArgs,
  claim: ClaimRow,
  totals: ClaimTotals,
  derived: string,
  reopen: boolean,
): Promise<void> {
  const updated = await executor
    .request()
    .input('id', sql.Int, claim.id)
    .input('expected_status', sql.VarChar(20), effectiveStatus(claim))
    .input('num_details', sql.Int, totals.numDetails)
    .input('major_tier', sql.VarChar(20), totals.majorTierLabel)
    .input('major_amount', sql.Decimal(12, 2), totals.majorAmount > 0 ? totals.majorAmount : null)
    .input('trip_total', sql.Decimal(12, 2), totals.tripTotal)
    .input('ccr_email', sql.VarChar(255), args.ccrEmail)
    .input('derived', sql.NVarChar(400), derived)
    .input('amendment_count', sql.Int, totals.amendmentCount)
    .query(`
      UPDATE fc_runner_submissions
      SET num_details = @num_details,
          major_claim_tier = @major_tier,
          major_claim_amount = @major_amount,
          trip_allowance_total = @trip_total,
          ccr_email = @ccr_email,
          derived_from_report_ids = @derived,
          amendment_count = @amendment_count,
          projected_at = GETDATE(),
          source = 'MOBILE',
          approval_status = 'PENDING'${reopen ? ', approved_by = NULL, approved_at = NULL, rejection_reason = NULL' : ''}
      WHERE id = @id
        AND (approval_status = @expected_status OR (approval_status IS NULL AND @expected_status = 'PENDING'))
    `);
  assertRowTouched(updated);
}

/**
 * Re-project the (job, CCR) claim row from the effective reports after an
 * amendment. Must run on the same executor (transaction) as the amendment.
 * Overtime and expense columns stay owned by the submit route.
 *
 *   PENDING   → totals rewritten in place
 *   REJECTED  → same row back to PENDING with the new totals (unique index
 *               forbids a second row per job+CCR)
 *   APPROVED  → row untouched; one net PENDING delta carries the difference
 *               against the approved money (stale PENDING deltas voided)
 */
export async function projectRunnerClaim(
  executor: ClaimExecutor,
  args: ProjectionArgs,
  opts: Pick<ClaimTotalsOptions, 'rates'> = {},
): Promise<ProjectionOutcome> {
  // Lock the claim row FIRST so concurrent amendments on the same job+CCR
  // queue behind each other before any totals are read.
  const claim = await findClaim(executor, args);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial (and must follow the row lock)
  const totals = await computeClaimTotals(executor, args, opts);
  const derived = JSON.stringify(totals.reportIds).slice(0, 400);

  if (!claim) {
    return { outcome: 'inserted', claimId: await insertClaim(executor, args, totals, derived) };
  }
  const status = effectiveStatus(claim);
  if (status === 'APPROVED') {
    await writeDelta(executor, args, claim, totals, derived);
    return { outcome: 'delta', claimId: claim.id };
  }
  const reopen = status === 'REJECTED';
  await rewriteClaim(executor, args, claim, totals, derived, reopen);
  return { outcome: reopen ? 'reopened' : 'updated', claimId: claim.id };
}
