// Early starts list — every filed CCR visit started before 08:30 SGT, with
// the latest Traffic decision. Built from effective (non-superseded,
// non-failed) reports joined to the visit's pair in workshop_scopes, which
// holds the Start stamp.
import { sql } from '@/lib/db';
import { sgDateString } from '@/lib/sgTime';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  classifyEarlyStart,
  minutesBeforeCutoff,
  type EarlyStartDecision,
  type EarlyStartState,
} from '@/lib/claims/earlyStart';
import type { ClaimExecutor } from './projectRunnerClaim';

export interface EarlyStartItem {
  /** `${jobId}:${visitSeq ?? '-'}:${mobileUserId}` — stable list key. */
  key: string;
  jobId: string;
  jobRef: string | null;
  vehicleNumber: string | null;
  company: string | null;
  workshop: string | null;
  scope: string | null;
  visitSeq: number | null;
  mobileUserId: string;
  ccrName: string | null;
  ccrEmail: string | null;
  startedAt: string;
  completedAt: string | null;
  minutesEarly: number;
  state: EarlyStartState;
  /** CCR ticked $25 on the form and the automatic rule dropped it. */
  requestedByCcr: boolean;
  /** Effective report the money rides on. */
  reportId: string;
  numberOfDetail: number;
  reportTier: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
}

export type EarlyStartFilter = { date: string } | { jobId: string };

type Row = Record<string, unknown>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function scopeSql(req: sql.Request, filter: EarlyStartFilter): string {
  if ('jobId' in filter) {
    req.input('job_id', sql.NVarChar(100), filter.jobId);
    return 'dr.detailing_job_id = @job_id';
  }
  if (!DATE_RE.test(filter.date)) throw new Error(`Invalid early-start date: ${filter.date}`);
  req.input('date', sql.Date, filter.date);
  // The report day can sit a day off the Start (late filing, midnight); the
  // exact SGT Start day is checked in TS.
  return 'COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) BETWEEN DATEADD(day, -1, @date) AND DATEADD(day, 1, @date)';
}

async function queryRows(executor: ClaimExecutor, filter: EarlyStartFilter): Promise<Row[]> {
  const req = executor.request();
  const scope = scopeSql(req, filter);
  const result = await req.query(`
    SELECT TOP 500
      dr.id AS report_id, dr.detailing_job_id AS job_id, dr.mobile_user_id, dr.visit_seq,
      dr.major_job_claim, dr.number_of_detail,
      j.detail_id, j.vehicle_number, j.company, j.time_slot, j.workshop_scopes,
      mu.email AS ccr_email,
      COALESCE(NULLIF(LTRIM(RTRIM(wu.full_name)), ''), mu.full_name) AS ccr_name,
      dec.decision, dec.note, dec.decided_by_name, dec.created_at AS decided_at,
      CASE WHEN adj.hit IS NULL THEN 0 ELSE 1 END AS requested_by_ccr
    FROM detailing_reports dr
    JOIN fc_detailing_jobs j ON j.id = dr.detailing_job_id
    LEFT JOIN mobile_users mu ON mu.id = dr.mobile_user_id
    OUTER APPLY (SELECT TOP 1 u.full_name FROM users u WHERE LOWER(u.email) = LOWER(mu.email)) wu
    OUTER APPLY (
      SELECT TOP 1 d.decision, d.note, d.decided_by_name, d.created_at
      FROM fc_early_start_decisions d
      WHERE d.job_id = dr.detailing_job_id AND d.mobile_user_id = dr.mobile_user_id
        AND ISNULL(d.visit_seq, -1) = ISNULL(dr.visit_seq, -1)
      ORDER BY d.id DESC
    ) dec
    OUTER APPLY (
      SELECT TOP 1 1 AS hit FROM fc_detailing_job_actions a
      WHERE a.job_id = dr.detailing_job_id AND a.action = 'CLAIM_TIER_ADJUSTED'
        AND LOWER(a.actor_email) = LOWER(mu.email)
    ) adj
    WHERE ${effectiveReportPredicate('dr')} AND dr.failed_at IS NULL AND ${scope}
  `);
  return result.recordset as Row[];
}

const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const iso = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : v == null ? null : String(v);

/** The report's visit pair: its seq, else (legacy, no seq) the CCR's latest completed pair. */
function visitPair(pairs: (WorkshopScopePair & { seq: number })[], seq: number | null, email: string | null): (WorkshopScopePair & { seq: number }) | undefined {
  if (seq !== null) return pairs.find((p) => p.seq === seq);
  const who = (email ?? '').trim().toLowerCase();
  return pairs
    .filter((p) => who !== '' && (p.ccrEmail ?? '').trim().toLowerCase() === who && p.completedAt)
    .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)))[0];
}

function toItem(r: Row, date: string | null): EarlyStartItem | null {
  const pairs = withPairSeqs(normalizeWorkshopScopes(str(r.workshop_scopes)));
  const visitSeq = r.visit_seq == null ? null : Number(r.visit_seq);
  const pair = visitPair(pairs, visitSeq, str(r.ccr_email));
  const startedAt = pair?.startedAt ?? null;
  if (!startedAt || (date && sgDateString(new Date(startedAt)) !== date)) return null;
  const reportTier = str(r.major_job_claim);
  const decision = str(r.decision) as EarlyStartDecision | null;
  const verdict = classifyEarlyStart({
    jobRef: str(r.detail_id),
    timeSlot: str(r.time_slot),
    visitSeq: visitSeq ?? pair?.seq ?? null,
    firstSeq: pairs.length ? Math.min(...pairs.map((p) => p.seq)) : null,
    startedAt,
    reportTier,
    decision,
  });
  if (!verdict.candidate) return null;
  const jobId = String(r.job_id);
  const mobileUserId = String(r.mobile_user_id);
  return {
    key: `${jobId}:${visitSeq ?? '-'}:${mobileUserId}`,
    jobId,
    jobRef: str(r.detail_id),
    vehicleNumber: str(r.vehicle_number),
    company: str(r.company),
    workshop: str(pair?.workshop),
    scope: str(pair?.scope),
    visitSeq,
    mobileUserId,
    ccrName: str(r.ccr_name),
    ccrEmail: str(r.ccr_email),
    startedAt,
    completedAt: pair?.completedAt ?? null,
    minutesEarly: minutesBeforeCutoff(startedAt),
    state: verdict.state,
    requestedByCcr: Number(r.requested_by_ccr) === 1,
    reportId: String(r.report_id),
    numberOfDetail: Number(r.number_of_detail ?? 0),
    reportTier,
    decidedBy: str(r.decided_by_name),
    decidedAt: iso(r.decided_at),
    note: str(r.note),
  };
}

/** Early-start visits for one SGT Start day or one job, earliest Start first. */
export async function loadEarlyStarts(executor: ClaimExecutor, filter: EarlyStartFilter): Promise<EarlyStartItem[]> {
  const rows = await queryRows(executor, filter);
  const date = 'date' in filter ? filter.date : null;
  return rows
    .map((r) => toItem(r, date))
    .filter((i): i is EarlyStartItem => i !== null)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
