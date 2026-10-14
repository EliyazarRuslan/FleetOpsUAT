// Early jobs for the Command Center: the day's tagged jobs from the moment
// they are tagged (plus the ones Traffic untagged, so they can be re-tagged),
// or one job whatever its tag (drawer toggle, Claim / Allowance card).
import { sql } from '@/lib/db';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyJobPays, earlyJobState, type EarlyJobSource, type EarlyJobState } from '@/lib/claims/earlyStart';
import { cutoffLabel, isTaggableJobTime, parseJobTimeMinutes } from '@/lib/claims/earlyJobTime';
import { earlyJobIneligibleReason, earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { earlyJobFrom, toEarlyJobRow, type EarlyJobRow } from './earlyJobStore';
import { filedEarlyJob25 } from './earlyJobReport';

export interface EarlyJobItem {
  jobId: string;
  jobRef: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobTime: string | null;
  jobDate: string;
  state: EarlyJobState;
  source: EarlyJobSource | null;
  /** Cancelled / failed with the 25 still filed - Traffic decides ("Job cancelled — Traffic decides"). */
  jobClosed: boolean;
  /** The job's status as stored (upper-cased), for the closed label. */
  jobStatus: string | null;
  /** Job Time 06:00-09:15 — Re-tag allowed. */
  taggable: boolean;
  /** Why Re-tag / the drawer toggle is disabled (Job Time, closed job, recovery lane), or null. */
  retagBlockedReason: string | null;
  /** The visit the $25 rides on (first CCR visit, Q1). */
  visitSeq: number | null;
  ccrName: string | null;
  ccrEmail: string | null;
  /** CCR the latest Depart / decision row is about (cap identity). */
  mobileUserId: string | null;
  departedAt: string | null;
  /** The phone's own tap time of a queued offline Depart ("phone says HH:MM"); shown on LATE rows. */
  departReportedAt: string | null;
  startedAt: string | null;
  /** "12 min before 08:30" / "17 min late". */
  departLabel: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
}

export type EarlyJobFilter = { date: string } | { jobId: string };

const CLOSED = new Set(['CANCELLED', 'FAILED']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function toEarlyJobItem(row: EarlyJobRow): EarlyJobItem {
  const pairs = withPairSeqs(normalizeWorkshopScopes(row.pairsRaw));
  const visitSeq = earlyVisitSeq(pairs, row.jobRef, row.timeSlot);
  const pair = pairs.find((p) => p.seq === visitSeq);
  const departedAt = pair?.departedAt ?? null;
  const state = earlyJobState(row.earlyJob, row.latest?.decision ?? null);
  return {
    jobId: row.jobId,
    jobRef: row.jobRef,
    vehicleNumber: row.vehicleNumber,
    company: row.company,
    jobTime: row.jobTime,
    jobDate: row.jobDate,
    state,
    source: row.source,
    jobStatus: row.status ? row.status.trim().toUpperCase() : null,
    // Only a closed job that still pays waits on Traffic; the rest are just closed.
    jobClosed: CLOSED.has((row.status ?? '').trim().toUpperCase()) && earlyJobPays(state),
    taggable: isTaggableJobTime(row.jobTime),
    retagBlockedReason: earlyJobIneligibleReason(row),
    visitSeq,
    ccrName: pair?.ccr ?? null,
    ccrEmail: pair?.ccrEmail ?? null,
    mobileUserId: row.latest?.mobileUserId ?? null,
    departedAt,
    departReportedAt: pair?.departReportedAt ?? null,
    startedAt: pair?.startedAt ?? null,
    departLabel: cutoffLabel(departedAt),
    decidedBy: row.latest?.decidedBy ?? null,
    decidedAt: row.latest?.decidedAt ?? null,
    note: row.latest?.note ?? null,
  };
}

function whereFor(req: sql.Request, filter: EarlyJobFilter): string {
  if ('jobId' in filter) {
    req.input('job_id', sql.NVarChar(100), filter.jobId);
    return 'j.id = @job_id';
  }
  if (!DATE_RE.test(filter.date)) throw new Error(`Invalid Early Job date: ${filter.date}`);
  req.input('date', sql.Date, filter.date);
  return `j.job_date = @date
    AND (j.early_job = 1 OR (j.early_job = 0 AND j.early_job_source = 'TRAFFIC'))
    AND (j.status IS NULL OR j.status NOT IN ('CANCELLED', 'FAILED')
         OR (j.early_job = 1 AND lg.decision IN ('ON_TIME', 'RESTORED')))`;
}

const jobTimeOrder = (i: EarlyJobItem): number => parseJobTimeMinutes(i.jobTime) ?? 24 * 60;

export async function loadEarlyJobs(executor: ClaimExecutor, filter: EarlyJobFilter): Promise<EarlyJobItem[]> {
  const req = executor.request();
  const where = whereFor(req, filter);
  const r = await req.query(`${earlyJobFrom()} WHERE ${where}`);
  const rows = (r.recordset as Record<string, unknown>[]).map(toEarlyJobRow);
  const kept = await Promise.all(rows.map((row) => keepRow(executor, row, filter)));
  return rows
    .filter((_, i) => kept[i])
    .map(toEarlyJobItem)
    .sort((a, b) => jobTimeOrder(a) - jobTimeOrder(b) || a.jobId.localeCompare(b.jobId));
}

/** A closed job stays on the day list only while its early 25 is still filed (a job asked for by id always shows). */
async function keepRow(executor: ClaimExecutor, row: EarlyJobRow, filter: EarlyJobFilter): Promise<boolean> {
  if ('jobId' in filter || !CLOSED.has((row.status ?? '').trim().toUpperCase())) return true;
  return filedEarlyJob25(executor, row);
}
