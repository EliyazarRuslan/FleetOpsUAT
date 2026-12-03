// Same Trip office view + retro-zeroing (Task 3). The GET payload the Command
// Center card reads, and the after-link pass that sets already-filed follower
// claims to $0 (PENDING / absent claims only; approved money is flagged).
import { sql } from '@/lib/db';
import { amendDetailingReport } from '@/server/detailing/amendReport';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import { sgDateString } from '@/lib/sgTime';
import { isReportVisitFollower, isSameTripFollower } from './follower';
import { loadTrip, linkCandidates, MAX_TRIP_JOBS, SameTripError, type LinkCandidate } from './store';

type Executor = { request: () => sql.Request };

export type ClaimState = 'PAYS' | 'SAME_TRIP_ZERO' | 'APPROVED_NEEDS_AMEND' | 'NEEDS_MANUAL' | 'NONE';

/** Why a follower's money needs a hand fix. */
export type ManualKind = 'CLAIM_APPROVED' | 'FAILED_VISIT' | 'INCENTIVE' | 'NO_EMAIL';

export interface TripClaimView {
  ccrName: string | null;
  ccrEmail: string | null;
  visitSeq: number | null;
  amount: number;
  approvalStatus: string | null;
  /** A failed-visit pay row (paid from the Timesheet, not amendable). */
  failed: boolean;
  state: ClaimState;
}

export interface TripMemberView {
  jobId: string;
  vehicleNumber: string | null;
  model: string | null;
  jobScope: string | null;
  status: string | null;
  date: string | null;
  timeSlot: string | null;
  ccr: string | null;
  isSelf: boolean;
  claims: TripClaimView[];
}

export interface TripView {
  tripId: string | null;
  canEdit: boolean;
  members: TripMemberView[];
}

export const SAME_TRIP_UNLINK_NOTE = 'Claims already set to $0 stay $0 — amend by hand if needed.';
export const SAME_TRIP_CHANGE_REASON = 'Same trip — pays once';

interface ReportRow {
  id: string;
  job_id: string;
  mobile_user_id: string | null;
  visit_seq: number | null;
  number_of_detail: number | null;
  total_trip_allowance: number | string | null;
  email: string | null;
  full_name: string | null;
  approval_status: string | null;
  failed_at: Date | string | null;
  detail_date: Date | string | null;
}

interface JobExtraRow {
  id: string;
  vehicle_model: string | null;
  time_slot: string | null;
}

const idParams = (req: sql.Request, ids: readonly string[]) => {
  ids.forEach((id, i) => req.input(`j${i}`, sql.NVarChar(100), id));
  return ids.map((_, i) => `@j${i}`).join(', ');
};

/** Effective report lines (filed, auto and failed-visit pay rows) of the given jobs with the CCR's claim status. */
async function loadReportLines(pool: Executor, jobIds: readonly string[]): Promise<ReportRow[]> {
  if (jobIds.length === 0) return [];
  const req = pool.request();
  const list = idParams(req, jobIds);
  const r = await req.query<ReportRow>(`
    SELECT dr.id, dr.detailing_job_id AS job_id, dr.mobile_user_id, dr.visit_seq, dr.number_of_detail,
      dr.total_trip_allowance, dr.failed_at, dr.detail_date, mu.email, mu.full_name, sub.approval_status
    FROM detailing_reports dr
    LEFT JOIN mobile_users mu ON mu.id = dr.mobile_user_id
    OUTER APPLY (
      SELECT TOP 1 s.approval_status FROM fc_runner_submissions s
      WHERE s.job_id = dr.detailing_job_id AND s.mobile_user_id = dr.mobile_user_id
      ORDER BY s.submitted_at DESC
    ) sub
    WHERE dr.detailing_job_id IN (${list}) AND ${effectiveReportPredicate('dr')}
    ORDER BY dr.detailing_job_id, dr.visit_seq, dr.submitted_at`);
  return r.recordset;
}

const isPending = (status: string | null) => status === null || status.trim().toUpperCase() === 'PENDING';
const isRejected = (status: string | null) => (status ?? '').trim().toUpperCase() === 'REJECTED';

/** The report's own SGT day when it has no visit pair (detail_date is local midnight). */
function rowDay(row: ReportRow): string | undefined {
  const d = row.detail_date;
  if (!d) return undefined;
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? undefined : sgDateString(d);
  const m = /^\d{4}-\d{2}-\d{2}/.exec(String(d));
  return m ? m[0] : undefined;
}

const toDate = (v: Date | string | null): Date | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const whoOf = (row: ReportRow) => ({ email: row.email as string, name: row.full_name?.trim() || null });

/** True when this line's visit is a follower of its trip (failed rows judged as a failed visit). */
async function lineIsFollower(pool: Executor, row: ReportRow): Promise<boolean> {
  if (!row.email) return false;
  const failedAt = toDate(row.failed_at);
  if (row.failed_at) {
    if (!failedAt) return false;
    return isSameTripFollower(pool, {
      jobId: row.job_id, who: whoOf(row), seq: row.visit_seq, startedAt: null, outcome: 'FAILED',
      dayIso: sgDateString(failedAt), at: failedAt.toISOString(),
    });
  }
  return isReportVisitFollower(pool, {
    jobId: row.job_id, who: whoOf(row), visitSeq: row.visit_seq, fallbackDayIso: rowDay(row),
  });
}

async function claimView(pool: Executor, row: ReportRow): Promise<TripClaimView> {
  const amount = Number(row.total_trip_allowance ?? 0);
  const base = {
    ccrName: row.full_name?.trim() || null,
    ccrEmail: row.email ?? null,
    visitSeq: row.visit_seq,
    amount,
    approvalStatus: row.approval_status,
    failed: !!row.failed_at,
  };
  const follower = await lineIsFollower(pool, row);
  // "$0 — same trip" only on a follower's line; a lead's own $0 line (office
  // deduction, $0 rate) is just what it pays.
  if (amount <= 0) return { ...base, state: follower ? 'SAME_TRIP_ZERO' : 'PAYS' };
  if (!follower) return { ...base, state: 'PAYS' };
  if (row.failed_at || isPending(row.approval_status)) return { ...base, state: 'NEEDS_MANUAL' };
  return { ...base, state: 'APPROVED_NEEDS_AMEND' };
}

/** 404 when the job does not exist. */
export async function assertJobExists(pool: Executor, jobId: string): Promise<void> {
  const r = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query('SELECT 1 AS ok FROM fc_detailing_jobs WHERE id = @id');
  if (r.recordset.length === 0) throw new SameTripError('NOT_FOUND');
}

/** The trip card payload; `{ tripId: null, members: [] }` when the job is unlinked. */
export async function loadTripView(pool: Executor, jobId: string, canEdit: boolean): Promise<TripView> {
  await assertJobExists(pool, jobId);
  const trip = await loadTrip(pool, jobId);
  if (!trip) return { tripId: null, canEdit, members: [] };
  const jobs = trip.jobs.slice(0, MAX_TRIP_JOBS);
  const ids = jobs.map((j) => j.id);
  const extraReq = pool.request();
  const extras = await extraReq.query<JobExtraRow>(
    `SELECT id, vehicle_model, time_slot FROM fc_detailing_jobs WHERE id IN (${idParams(extraReq, ids)})`,
  );
  const lines = await loadReportLines(pool, ids);
  const claimsByJob = new Map<string, TripClaimView[]>();
  for (const line of lines) {
    if (isRejected(line.approval_status) && !line.failed_at) continue;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- at most a handful of report lines per trip
    const view = await claimView(pool, line);
    claimsByJob.set(line.job_id, [...(claimsByJob.get(line.job_id) ?? []), view]);
  }
  const members = jobs.map((j): TripMemberView => {
    const extra = extras.recordset.find((e) => e.id === j.id);
    return {
      jobId: j.id,
      vehicleNumber: j.vehicleNumber,
      model: extra?.vehicle_model ?? null,
      jobScope: j.jobScope,
      status: j.status,
      date: j.date,
      timeSlot: extra?.time_slot ?? null,
      ccr: j.ccr,
      isSelf: j.id === jobId,
      claims: claimsByJob.get(j.id) ?? [{
        ccrName: j.ccr, ccrEmail: null, visitSeq: null, amount: 0, approvalStatus: null, failed: false, state: 'NONE',
      }],
    };
  });
  return { tripId: trip.tripId, canEdit, members };
}

/** Candidates the picker may offer: not already in this trip, trip not full. */
export async function offerableCandidates(pool: Executor, jobId: string, q?: string): Promise<LinkCandidate[]> {
  await assertJobExists(pool, jobId);
  const [raw, own] = await Promise.all([linkCandidates(pool, jobId, q), loadTrip(pool, jobId)]);
  const ownIds = new Set(own?.jobs.map((j) => j.id) ?? []);
  const sizeOfTrip = new Map<string, number>();
  const tripIds = [...new Set(raw.map((c) => c.sameTripId).filter((t): t is string => !!t && t !== own?.tripId))];
  if (tripIds.length > 0) {
    const req = pool.request();
    tripIds.forEach((t, i) => req.input(`t${i}`, sql.NVarChar(100), t));
    const r = await req.query<{ same_trip_id: string; n: number }>(
      `SELECT same_trip_id, COUNT(*) AS n FROM fc_detailing_jobs
       WHERE same_trip_id IN (${tripIds.map((_, i) => `@t${i}`).join(', ')}) GROUP BY same_trip_id`,
    );
    r.recordset.forEach((row) => sizeOfTrip.set(row.same_trip_id, Number(row.n)));
  }
  const mine = own?.jobs.length ?? 1;
  return raw.filter((c) => {
    if (ownIds.has(c.id)) return false;
    // Linking merges both groups: the union must fit the cap.
    const theirs = c.sameTripId ? sizeOfTrip.get(c.sameTripId) ?? 1 : 1;
    return mine + theirs <= MAX_TRIP_JOBS;
  });
}

export interface NeedsManualAmend {
  jobId: string;
  vehicleNumber: string | null;
  ccr: string | null;
  amount: number;
  kind: ManualKind;
}

export interface RetroResult {
  amended: number;
  needsManualAmend: NeedsManualAmend[];
  /** True when part of the pass failed after the link committed (see the server log). */
  error?: true;
}

/** PENDING fc_incentives accruals (inc_<jobId>) of the given jobs. */
async function pendingIncentives(pool: Executor, jobIds: readonly string[]): Promise<Map<string, { amount: number; ccr: string | null }>> {
  const req = pool.request();
  const list = idParams(req, jobIds);
  const r = await req.query<{ job_id: string; amount: number | string; driver_name: string | null }>(
    `SELECT job_id, amount, driver_name FROM fc_incentives WHERE job_id IN (${list}) AND status = 'PENDING' AND amount > 0`,
  );
  return new Map(r.recordset.map((row) => [row.job_id, { amount: Number(row.amount), ccr: row.driver_name }]));
}

/**
 * After a link commit: every member's effective report line that still pays
 * a trip allowance but whose visit is now a follower is amended to $0 when
 * the CCR's claim is PENDING / absent. Money that cannot be amended is
 * returned in needsManualAmend with a `kind`: CLAIM_APPROVED (approved/paid
 * claim), FAILED_VISIT (Timesheet pay row), INCENTIVE (PENDING fc_incentives
 * accrual of a follower job), NO_EMAIL (CCR unknown). REJECTED claims pay
 * nothing and are skipped. The amend re-projects the (job, CCR) claim, so
 * fc_runner_submissions totals follow. Best effort: one failing line never
 * fails the link.
 */
export async function retroZeroFollowers(
  pool: Executor,
  jobs: ReadonlyArray<{ jobId: string; vehicleNumber: string | null }>,
  actor: { userId: number; email: string; fullName?: string },
): Promise<RetroResult> {
  const result: RetroResult = { amended: 0, needsManualAmend: [] };
  const fail = () => { result.error = true; };
  try {
    const plates = new Map(jobs.map((j) => [j.jobId, j.vehicleNumber]));
    const manual = (line: ReportRow, kind: ManualKind) => result.needsManualAmend.push({
      jobId: line.job_id,
      vehicleNumber: plates.get(line.job_id) ?? null,
      ccr: line.full_name?.trim() || line.email,
      amount: Number(line.total_trip_allowance ?? 0),
      kind,
    });
    const lines = (await loadReportLines(pool, jobs.map((j) => j.jobId)))
      .filter((l) => Number(l.total_trip_allowance ?? 0) > 0 && !(isRejected(l.approval_status) && !l.failed_at));
    const followerJobs = new Set<string>();
    for (const line of lines) {
      try {
        if (!line.email) { manual(line, 'NO_EMAIL'); continue; }
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- amends touch one claim at a time; keep them serial
        if (!(await lineIsFollower(pool, line))) continue;
        if (line.failed_at) { manual(line, 'FAILED_VISIT'); continue; }
        followerJobs.add(line.job_id);
        if (!isPending(line.approval_status)) { manual(line, 'CLAIM_APPROVED'); continue; }
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- see above
        await amendDetailingReport({
          reportId: line.id,
          actor: { kind: 'WEB', userId: actor.userId, email: actor.email, fullName: actor.fullName },
          patch: { numberOfDetail: 0, majorJobClaim: null },
          changeReason: SAME_TRIP_CHANGE_REASON,
        });
        result.amended += 1;
      } catch (err) {
        fail();
        console.error(`[same trip] retro amend failed (report ${line.id}):`, err);
      }
    }
    if (followerJobs.size > 0) {
      try {
        const incentives = await pendingIncentives(pool, [...followerJobs]);
        for (const [jobId, inc] of incentives) {
          result.needsManualAmend.push({
            jobId, vehicleNumber: plates.get(jobId) ?? null, ccr: inc.ccr, amount: inc.amount, kind: 'INCENTIVE',
          });
        }
      } catch (err) {
        fail();
        console.error('[same trip] incentive check failed:', err);
      }
    }
  } catch (err) {
    fail();
    console.error('[same trip] retro pass failed:', err);
  }
  return result;
}
