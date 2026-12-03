import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { tripAllowanceTotal } from '@/lib/claims/tripAllowance';
import { logAudit } from '@/server/audit';
import {
  loadRates,
  projectRunnerClaim,
  type ClaimExecutor,
  type ProjectionOutcome,
} from '@/server/claims/projectRunnerClaim';
import { sumTiers } from '@/server/claims/tiers';
import { enforceReportClaim } from '@/server/claims/enforceReportClaim';
import { resolveVisitEligibility } from '@/server/claims/visitEligibility';
import { isReportVisitFollower, loadJobTripId } from '@/server/sameTrip/follower';
import { sgDateString } from '@/lib/sgTime';
import { TIER_AMOUNTS } from '@/lib/claimEligibility';

/**
 * Amend a filed detailing report's claim figures.
 *
 * Nothing is overwritten: a new detailing_reports row is inserted as a copy of
 * the target with the patch applied and `supersedes_report_id` pointing back;
 * the target gets `superseded_at`. The (job, CCR) claim row is re-projected
 * on the same transaction (PENDING → rewritten, APPROVED → PENDING delta,
 * REJECTED → reopened). Spec: docs/superpowers/specs/2026-10-06-claim-amendments-design.md
 */

export type AmendActor =
  | { kind: 'MOBILE'; mobileUserId: string; email: string; fullName?: string | null }
  | { kind: 'WEB'; userId: number; email: string; fullName?: string };

export interface AmendPatch {
  numberOfDetail: number;
  /** Tier CSV as the mobile form sends it ("12", "25", "40", "32"); undefined keeps the target's. */
  majorJobClaim?: string | null;
  /** undefined keeps the target's remarks. */
  remarks?: string | null;
}

export interface AmendInput {
  reportId: string;
  actor: AmendActor;
  patch: AmendPatch;
  changeReason: string;
  /** Mobile idempotency key; a repeat returns the existing amendment. */
  clientReportId?: string;
}

export interface ClaimFigures {
  numberOfDetail: number;
  majorJobClaim: string | null;
  totalTripAllowance: number;
}

export interface AmendResult {
  reportId: string;
  supersededReportId: string;
  previous: ClaimFigures;
  current: ClaimFigures;
  projection: ProjectionOutcome | null;
  deduped: boolean;
}

export class AmendError extends Error {
  constructor(
    message: string,
    public readonly status: 403 | 404 | 409,
  ) {
    super(message);
    this.name = 'AmendError';
  }
}

type TargetRow = {
  id: string;
  detailing_job_id: string | null;
  mobile_user_id: string;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | null;
  visit_seq: number | null;
  detail_date: Date | string | null;
  superseded_at: Date | null;
  failed_at: Date | null;
  auto_claimed: number | boolean | null;
};

type DedupeRow = {
  id: string;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | null;
  supersedes_report_id: string;
  prev_number_of_detail: number | null;
  prev_major_job_claim: string | null;
  prev_total_trip_allowance: number | null;
};

/** Columns never copied onto the revision row (regenerated or set explicitly). */
const NOT_COPIED = new Set([
  'id', 'submitted_at', 'created_at', 'updated_at',
  // Set explicitly: the revision keeps the ORIGINAL report day. A null-dated
  // original falls back to its submit day, so its money never moves to the
  // day the amendment was filed.
  'detail_date',
  'number_of_detail', 'major_job_claim', 'total_trip_allowance', 'remarks',
  'supersedes_report_id', 'superseded_at', 'change_reason', 'amended_by', 'amended_via',
  'client_report_id', 'auto_claimed',
  // A revision is never a failed-visit pay row (loadTarget refuses those).
  'failed_at', 'failed_by', 'failure_reason', 'failure_reviewed_at', 'failure_reviewed_by',
]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ROLLBACK_LOG = '[amendReport] rollback failed:';
const AUDIT_LOG = '[amendReport] audit failed:';

let columnCache: string[] | null = null;

/** Copyable column names from the catalog, cached per process. Identifiers come from the sys catalog, never from input. */
async function copyableColumns(executor: ClaimExecutor): Promise<string[]> {
  if (columnCache) return columnCache;
  const r = await executor
    .request()
    .query<{ COLUMN_NAME: string }>(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'detailing_reports'",
    );
  columnCache = r.recordset
    .map((c) => c.COLUMN_NAME)
    .filter((c) => IDENT.test(c) && !NOT_COPIED.has(c));
  return columnCache;
}

/** Test seam. */
export function resetColumnCache(): void {
  columnCache = null;
}

/**
 * A repeated mobile submission returns the amendment it already produced.
 * Scoped to the requested report (and, for a mobile actor, to that CCR) so a
 * reused client id can never surface someone else's amendment.
 */
async function findDeduped(
  executor: ClaimExecutor,
  input: AmendInput & { clientReportId: string },
): Promise<AmendResult | null> {
  const { actor } = input;
  const req = executor
    .request()
    .input('client_report_id', sql.NVarChar(100), input.clientReportId)
    .input('report_id', sql.NVarChar(100), input.reportId);
  if (actor.kind === 'MOBILE') req.input('mobile_user_id', sql.NVarChar(100), actor.mobileUserId);
  const ccrFilter = actor.kind === 'MOBILE' ? 'AND r.mobile_user_id = @mobile_user_id' : '';
  const r = await req.query<DedupeRow>(`
      SELECT TOP 1 r.id, r.number_of_detail, r.major_job_claim, r.total_trip_allowance, r.supersedes_report_id,
             p.number_of_detail AS prev_number_of_detail, p.major_job_claim AS prev_major_job_claim,
             p.total_trip_allowance AS prev_total_trip_allowance
      FROM detailing_reports r
      INNER JOIN detailing_reports p ON p.id = r.supersedes_report_id
      WHERE r.client_report_id = @client_report_id
        AND r.supersedes_report_id = @report_id
        ${ccrFilter}
    `);
  const row = r.recordset[0];
  if (!row) return null;
  return {
    reportId: row.id,
    supersededReportId: row.supersedes_report_id,
    deduped: true,
    projection: null,
    previous: {
      numberOfDetail: Number(row.prev_number_of_detail ?? 0),
      majorJobClaim: row.prev_major_job_claim,
      totalTripAllowance: Number(row.prev_total_trip_allowance ?? 0),
    },
    current: {
      numberOfDetail: Number(row.number_of_detail ?? 0),
      majorJobClaim: row.major_job_claim,
      totalTripAllowance: Number(row.total_trip_allowance ?? 0),
    },
  };
}

/** Lock and validate the target row; every rejection maps to an HTTP status. */
async function loadTarget(
  executor: ClaimExecutor,
  reportId: string,
  actor: AmendActor,
): Promise<TargetRow & { detailing_job_id: string }> {
  const r = await executor
    .request()
    .input('id', sql.NVarChar(100), reportId)
    .query<TargetRow>(`
      SELECT id, detailing_job_id, mobile_user_id, number_of_detail, major_job_claim,
             total_trip_allowance, visit_seq, detail_date, superseded_at, failed_at, auto_claimed
      FROM detailing_reports WITH (UPDLOCK, ROWLOCK)
      WHERE id = @id
    `);
  const target = r.recordset[0];
  if (!target) throw new AmendError('Report not found', 404);
  // Ownership first: another CCR must not learn a row's state by probing it.
  if (actor.kind === 'MOBILE' && actor.mobileUserId !== target.mobile_user_id) {
    throw new AmendError('You can only amend your own report', 403);
  }
  if (target.superseded_at) {
    throw new AmendError('This report was already amended — reload and amend the latest version', 409);
  }
  if (target.failed_at) {
    throw new AmendError('Failed-visit pay rows are reviewed in the Timesheet, not amended', 409);
  }
  if (!target.detailing_job_id) throw new AmendError('Report is not linked to a job', 409);
  return { ...target, detailing_job_id: target.detailing_job_id };
}

/** Highest governed ($12/$25/$40) amount in a tier CSV; the $32 SRT tier is not gated. */
function governedMax(csv: string | null | undefined): number {
  const governed = new Set<string>(Object.values(TIER_AMOUNTS).map(String));
  return (csv ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => governed.has(t))
    .reduce((max, t) => Math.max(max, Number(t)), 0);
}

/**
 * A CCR may not amend their way to a tier the visit never qualified for.
 * Only a RAISE is gated (the target's tier was already enforced at submit, so
 * keeping or lowering it needs no visit lookup); the same enforcer as the
 * submit route keeps, lowers or drops the requested tier — never rejects.
 * WEB actors (CCE) are trusted and skip this.
 */
async function gateMobileTier(
  executor: ClaimExecutor,
  actor: AmendActor,
  target: TargetRow & { detailing_job_id: string },
  requested: string | null,
): Promise<string | null> {
  if (actor.kind !== 'MOBILE' || governedMax(requested) <= governedMax(target.major_job_claim)) return requested;
  const eligibility = await resolveVisitEligibility(executor, target.detailing_job_id, {
    email: actor.email,
    name: actor.fullName ?? null,
  });
  return enforceReportClaim({ majorJobClaim: requested ?? undefined }, eligibility.allowed).majorJobClaim ?? null;
}

/**
 * Fallback day when the row's visit pair cannot be found: the DATE column.
 * The driver (useUTC:false, SGT server) hands DATE back as LOCAL midnight, so
 * a Date is read through sgDateString, never toISOString.
 */
function rowDay(target: TargetRow): string | undefined {
  const d = target.detail_date;
  if (!d) return undefined;
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? undefined : sgDateString(d);
  const m = /^\d{4}-\d{2}-\d{2}/.exec(String(d));
  return m ? m[0] : undefined;
}

/** The CCR who filed the row: email AND name, so name-only recorded visits match too. */
async function resolveCcrIdentity(
  executor: ClaimExecutor,
  actor: AmendActor,
  mobileUserId: string,
): Promise<{ email: string; name: string | null }> {
  if (actor.kind === 'MOBILE') return { email: actor.email, name: actor.fullName ?? null };
  const r = await executor
    .request()
    .input('id', sql.NVarChar(100), mobileUserId)
    .query<{ email: string | null; full_name: string | null }>(
      'SELECT email, full_name FROM mobile_users WHERE id = @id',
    );
  const row = r.recordset[0];
  if (!row?.email) throw new AmendError('CCR account not found for this report', 409);
  return { email: row.email, name: row.full_name?.trim() || null };
}

/** True when the target row's visit is a later visit of an already-paid trip. Never throws. */
async function isFollowerRow(
  executor: ClaimExecutor,
  target: TargetRow & { detailing_job_id: string },
  actor: AmendActor,
): Promise<boolean> {
  try {
    const tripId = await loadJobTripId(executor, target.detailing_job_id);
    if (!tripId) return false;
    const who = await resolveCcrIdentity(executor, actor, target.mobile_user_id);
    // Day AND instant come from the row's own visit pair (visit_seq, else the
    // CCR's current pair); the DATE column is only the fallback.
    return await isReportVisitFollower(executor, {
      jobId: target.detailing_job_id,
      who,
      visitSeq: target.visit_seq,
      fallbackDayIso: rowDay(target),
    });
  } catch (err) {
    console.error('[amendReport] follower check failed — amending normally:', err);
    return false;
  }
}

/** Trip allowance = tier money flat, else $2 × details, from the active rate card. */
async function computeFigures(
  executor: ClaimExecutor,
  target: TargetRow & { detailing_job_id: string },
  patch: AmendPatch,
  actor: AmendActor,
  rates: Record<string, number>,
): Promise<ClaimFigures> {
  // Amend never pays a Same Trip follower: its row is clamped to 0 details /
  // no tier / $0 whatever the patch says (judged on the row's own visit day).
  if (await isFollowerRow(executor, target, actor)) {
    return { numberOfDetail: 0, majorJobClaim: null, totalTripAllowance: 0 };
  }
  const perDetail = rates.per_detail ?? 0;
  const requested = patch.majorJobClaim === undefined ? target.major_job_claim : patch.majorJobClaim;
  const majorJobClaim = await gateMobileTier(executor, actor, target, requested);
  const totalTripAllowance = tripAllowanceTotal(patch.numberOfDetail, sumTiers(majorJobClaim, rates).amount, perDetail);
  return { numberOfDetail: patch.numberOfDetail, majorJobClaim, totalTripAllowance };
}

type RevisionArgs = {
  newId: string;
  target: TargetRow;
  figures: ClaimFigures;
  input: AmendInput;
};

/** INSERT … SELECT: copy the target row, overlay the patch, link back. */
async function insertRevision(executor: ClaimExecutor, args: RevisionArgs): Promise<void> {
  const { newId, target, figures, input } = args;
  const columns = await copyableColumns(executor);
  const cols = columns.map((c) => `[${c}]`).join(', ');
  const remarksSql = input.patch.remarks === undefined ? '[remarks]' : '@remarks';
  const req = executor
    .request()
    .input('new_id', sql.NVarChar(100), newId)
    .input('target', sql.NVarChar(100), target.id)
    .input('number_of_detail', sql.Int, figures.numberOfDetail)
    .input('major_job_claim', sql.NVarChar(50), figures.majorJobClaim)
    .input('total_trip_allowance', sql.Decimal(12, 2), figures.totalTripAllowance)
    .input('change_reason', sql.NVarChar(500), input.changeReason)
    .input('amended_by', sql.NVarChar(255), input.actor.email)
    .input('amended_via', sql.VarChar(10), input.actor.kind)
    .input('client_report_id', sql.NVarChar(100), input.clientReportId ?? null);
  if (input.patch.remarks !== undefined) req.input('remarks', sql.NVarChar(2000), input.patch.remarks);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  await req.query(`
      INSERT INTO detailing_reports (
        [id], ${cols}, [detail_date],
        [number_of_detail], [major_job_claim], [total_trip_allowance], [remarks],
        [supersedes_report_id], [change_reason], [amended_by], [amended_via], [client_report_id], [auto_claimed],
        [submitted_at], [created_at], [updated_at]
      )
      SELECT @new_id, ${cols}, COALESCE([detail_date], CAST([submitted_at] AS DATE)),
             @number_of_detail, @major_job_claim, @total_trip_allowance, ${remarksSql},
             @target, @change_reason, @amended_by, @amended_via, @client_report_id, 0,
             GETDATE(), GETDATE(), GETDATE()
      FROM detailing_reports WHERE id = @target
  `);
}

async function stampSuperseded(executor: ClaimExecutor, targetId: string): Promise<void> {
  await executor
    .request()
    .input('id', sql.NVarChar(100), targetId)
    .query(`
      UPDATE detailing_reports
      SET superseded_at = GETDATE()
      WHERE id = @id AND superseded_at IS NULL
    `);
}

/** The projection keys the claim on the CCR's email; a WEB actor is not the CCR. */
async function resolveCcrEmail(
  executor: ClaimExecutor,
  actor: AmendActor,
  mobileUserId: string,
): Promise<string> {
  if (actor.kind === 'MOBILE') return actor.email;
  const r = await executor
    .request()
    .input('id', sql.NVarChar(100), mobileUserId)
    .query<{ email: string | null }>('SELECT email FROM mobile_users WHERE id = @id');
  const email = r.recordset[0]?.email;
  if (!email) throw new AmendError('CCR account not found for this report', 409);
  return email;
}

/** Everything that must succeed or fail together; runs inside the open transaction. */
export async function runAmendment(
  executor: ClaimExecutor,
  input: AmendInput,
): Promise<{ target: TargetRow; newId: string; figures: ClaimFigures; projection: ProjectionOutcome }> {
  const target = await loadTarget(executor, input.reportId, input.actor);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const rates = await loadRates(executor);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const figures = await computeFigures(executor, target, input.patch, input.actor, rates);
  const newId = randomUUID();
  await insertRevision(executor, { newId, target, figures, input });
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  await stampSuperseded(executor, target.id);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const ccrEmail = await resolveCcrEmail(executor, input.actor, target.mobile_user_id);
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- transaction executor is a single connection; requests must be serial
  const projection = await projectRunnerClaim(executor, {
    jobId: target.detailing_job_id,
    mobileUserId: target.mobile_user_id,
    ccrEmail,
    reason: input.changeReason,
    reportId: newId,
  }, { rates });
  return { target, newId, figures, projection };
}

export function auditAmendment(input: AmendInput, target: TargetRow, newId: string, figures?: ClaimFigures): void {
  const { actor } = input;
  const isWeb = actor.kind === 'WEB';
  logAudit({
    userId: isWeb ? actor.userId : 0,
    userEmail: actor.email,
    userName: isWeb ? actor.fullName || actor.email : actor.email,
    action: 'UPDATE',
    module: 'incentives',
    recordTable: 'detailing_reports',
    recordId: target.id,
    fieldName: 'number_of_detail',
    oldValue: String(target.number_of_detail ?? 0),
    newValue: String(figures?.numberOfDetail ?? input.patch.numberOfDetail),
    summary: `Amended claim on report ${target.id} → ${newId} (${actor.kind}): ${input.changeReason}`,
  }).catch((e) => console.error(AUDIT_LOG, e));
}

export async function amendDetailingReport(input: AmendInput): Promise<AmendResult> {
  const pool = await getPool();
  if (input.clientReportId) {
    const deduped = await findDeduped(pool, { ...input, clientReportId: input.clientReportId });
    if (deduped) return deduped;
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  const executor: ClaimExecutor = { request: () => new sql.Request(tx) };
  let done: Awaited<ReturnType<typeof runAmendment>>;
  try {
    done = await runAmendment(executor, input);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch((e) => console.error(ROLLBACK_LOG, e));
    throw err;
  }

  const { target, newId, figures, projection } = done;
  auditAmendment(input, target, newId, figures);
  return {
    reportId: newId,
    supersededReportId: target.id,
    deduped: false,
    previous: {
      numberOfDetail: Number(target.number_of_detail ?? 0),
      majorJobClaim: target.major_job_claim,
      totalTripAllowance: Number(target.total_trip_allowance ?? 0),
    },
    current: figures,
    projection,
  };
}
