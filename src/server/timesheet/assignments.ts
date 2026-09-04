/**
 * CCE assignments per day per employee — the qualifier for the $10 Daily WD /
 * $20 Saturday lines (a submitted report is no longer required).
 *
 * Two sources, unioned by job id:
 *   fc_mobile_dispatches   — status ≠ CANCELLED; DETAILING ids resolve to the
 *                            job's job_date, BREAKDOWN cases to the case's
 *                            source job (for the ref) and dispatched_at date.
 *   fc_detailing_jobs      — workshop_scopes pairs carrying the employee's
 *                            ccrEmail (day = job_date). The SQL LIKE is only a
 *                            prefilter; the TS parse of the JSON is the truth.
 *
 * Recovery when the dispatch is a BREAKDOWN case or the job is a CRSR /
 * BREAKDOWN-slot job — the same identity rule the timesheet grid uses.
 * Spec: docs/superpowers/specs/2026-09-04-earnings-ledger-design.md
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

export interface DayAssignments {
  /** Distinct assigned job ids (fc_detailing_jobs.id, or the breakdown case id when no source job). */
  jobIds: Set<string>;
  /** Subset of jobIds that are Recovery/Breakdown jobs by identity. */
  recoveryJobIds: Set<string>;
  /** Display refs (detail_id, falling back to the id), distinct, in first-seen order. */
  jobRefs: string[];
  /** Subset of jobRefs belonging to recoveryJobIds. */
  recoveryJobRefs: string[];
}

export interface AssignedJob {
  date: string; // yyyy-mm-dd
  jobId: string;
  jobRef: string | null;
  recovery: boolean;
}

interface DispatchRow {
  d: string;
  caseType: string;
  jobId: string;
  jobRef: string | null;
  timeSlot: string | null;
}

interface PairJobRow {
  d: string;
  id: string;
  jobRef: string | null;
  timeSlot: string | null;
  ws: string | null;
}

/** CRSR job ref or BREAKDOWN planner slot → Recovery job (timesheet.ts identity rule). */
export function isRecoveryJob(jobRef: string | null, timeSlot: string | null): boolean {
  return (
    String(timeSlot ?? '').toUpperCase() === 'BREAKDOWN' ||
    String(jobRef ?? '').trim().toUpperCase().startsWith('CRSR')
  );
}

/** Escape the LIKE metacharacters in a literal so it matches itself only. */
function likeLiteral(value: string): string {
  return value.replace(/[\\%_[]/g, (ch) => `\\${ch}`);
}

/** Does any workshop pair on this job name the employee (ccrEmail)? */
export function jobPairedToEmail(workshopScopes: string | null, email: string): boolean {
  const target = email.trim().toLowerCase();
  if (!target) return false;
  return normalizeWorkshopScopes(workshopScopes).some(
    (p) => (p.ccrEmail ?? '').trim().toLowerCase() === target,
  );
}

/** Pure fold: distinct jobs → per-day assignment buckets. Exported for tests. */
export function foldAssignments(jobs: readonly AssignedJob[]): Map<string, DayAssignments> {
  const out = new Map<string, DayAssignments>();
  for (const job of jobs) {
    let day = out.get(job.date);
    if (!day) {
      day = { jobIds: new Set(), recoveryJobIds: new Set(), jobRefs: [], recoveryJobRefs: [] };
      out.set(job.date, day);
    }
    if (day.jobIds.has(job.jobId)) continue;
    day.jobIds.add(job.jobId);
    if (job.recovery) day.recoveryJobIds.add(job.jobId);
    const ref = (job.jobRef ?? '').trim() || job.jobId;
    if (!day.jobRefs.includes(ref)) day.jobRefs.push(ref);
    if (job.recovery && !day.recoveryJobRefs.includes(ref)) day.recoveryJobRefs.push(ref);
  }
  return out;
}

async function loadDispatches(mobileUserId: string, from: string, to: string): Promise<AssignedJob[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('uid', sql.NVarChar(100), mobileUserId)
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<DispatchRow>(`
      SELECT CONVERT(varchar(10), COALESCE(j.job_date, CAST(d.dispatched_at AS DATE)), 23) AS d,
        d.case_type AS caseType,
        COALESCE(j.id, bc.source_detailing_job_id, d.case_id) AS jobId,
        COALESCE(j.detail_id, bj.detail_id) AS jobRef,
        COALESCE(j.time_slot, bj.time_slot) AS timeSlot
      FROM fc_mobile_dispatches d
      LEFT JOIN fc_detailing_jobs j ON d.case_type = 'DETAILING' AND j.id = d.case_id
      LEFT JOIN breakdown_cases bc ON d.case_type = 'BREAKDOWN' AND bc.id = d.case_id
      LEFT JOIN fc_detailing_jobs bj ON bj.id = bc.source_detailing_job_id
      WHERE d.mobile_user_id = @uid
        AND d.status <> 'CANCELLED'
        AND COALESCE(j.job_date, CAST(d.dispatched_at AS DATE)) BETWEEN @from AND @to
    `);
  return result.recordset.map((r) => ({
    date: r.d,
    jobId: String(r.jobId),
    jobRef: r.jobRef == null ? null : String(r.jobRef),
    recovery: String(r.caseType).toUpperCase() === 'BREAKDOWN' || isRecoveryJob(r.jobRef, r.timeSlot),
  }));
}

async function loadPairJobs(email: string, from: string, to: string): Promise<AssignedJob[]> {
  const target = email.trim().toLowerCase();
  if (!target) return [];
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .input('emailLike', sql.NVarChar(300), `%${likeLiteral(target)}%`)
    .query<PairJobRow>(`
      SELECT CONVERT(varchar(10), job_date, 23) AS d, id, detail_id AS jobRef, time_slot AS timeSlot,
        workshop_scopes AS ws
      FROM fc_detailing_jobs
      WHERE job_date BETWEEN @from AND @to
        AND (status IS NULL OR status <> 'CANCELLED')
        AND workshop_scopes LIKE @emailLike ESCAPE '\\'
    `);
  return result.recordset.flatMap((r) =>
    jobPairedToEmail(r.ws, target)
      ? [{
          date: r.d,
          jobId: String(r.id),
          jobRef: r.jobRef == null ? null : String(r.jobRef),
          recovery: isRecoveryJob(r.jobRef, r.timeSlot),
        }]
      : [],
  );
}

/**
 * Assigned jobs per day (inclusive yyyy-mm-dd window) for one employee —
 * dispatches by mobile user id ∪ workshop pairs by email, distinct by job id.
 */
export async function loadAssignedJobsByDay(
  mobileUserId: string,
  email: string,
  from: string,
  to: string,
): Promise<Map<string, DayAssignments>> {
  const [dispatches, pairs] = await Promise.all([
    loadDispatches(mobileUserId, from, to),
    loadPairJobs(email, from, to),
  ]);
  return foldAssignments([...dispatches, ...pairs]);
}
