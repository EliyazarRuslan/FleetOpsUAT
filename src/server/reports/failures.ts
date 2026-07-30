// Failure records for the planner.
//
// There is no FAILED job status. A failure is recorded in two places and the
// reports read both:
//   1. Per workshop visit — workshop_scopes[].failures[] ({ccr, at, reason}),
//      appended every time the CCE ticks a visit unsuccessful.
//   2. Per job — a reasoned fc_detailing_job_actions row with
//      action = 'MARKED_FAILED' (reason is mandatory, actor is stamped).
// A job counts as failed when either source has at least one entry inside the
// range, so "failed jobs" never depends on which surface the CCE used.
import { getReadPool, sql } from '@/lib/db';
import type { ReportRange } from './types';
import type { JobRow } from './jobs';

export type FailureSource = 'Visit' | 'Job action';

export interface FailureRecord {
  jobId: string;
  jobDate: string;
  vehicleNumber: string;
  company: string;
  /** Workshop visit scope for visit failures; blank for job-level actions. */
  scope: string;
  workshop: string;
  /** CCR on the visit, or the actor who marked the job failed. */
  person: string;
  at: Date | null;
  reason: string;
  source: FailureSource;
}

interface ActionRow {
  job_id?: unknown;
  reason?: unknown;
  detail?: unknown;
  actor_name?: unknown;
  created_at?: unknown;
}

/** Reason shown when a failure was recorded before the reason field was
 *  mandatory (legacy rows carry only {ccr, at}). */
export const NO_REASON = '(no reason recorded)';

/** Every failure entry attached to the given jobs, newest first. */
export async function loadFailures(range: ReportRange, jobs: readonly JobRow[]): Promise<FailureRecord[]> {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const records: FailureRecord[] = [];

  for (const job of jobs) {
    for (const pair of job.scopes) {
      for (const failure of pair.failures ?? []) {
        records.push({
          jobId: job.id,
          jobDate: job.jobDate,
          vehicleNumber: job.vehicleNumber,
          company: job.company,
          scope: pair.scope,
          workshop: pair.workshop,
          person: (failure.ccr ?? '').trim(),
          at: failure.at ? new Date(failure.at) : null,
          reason: (failure.reason ?? '').trim() || NO_REASON,
          source: 'Visit',
        });
      }
    }
  }

  for (const row of await loadMarkedFailedActions(range)) {
    const job = byId.get(String(row.job_id ?? ''));
    if (!job) continue;
    const detail = typeof row.detail === 'string' ? row.detail.trim() : '';
    records.push({
      jobId: job.id,
      jobDate: job.jobDate,
      vehicleNumber: job.vehicleNumber,
      company: job.company,
      scope: detail,
      workshop: '',
      person: typeof row.actor_name === 'string' ? row.actor_name.trim() : '',
      at: row.created_at instanceof Date ? row.created_at : null,
      reason: (typeof row.reason === 'string' ? row.reason.trim() : '') || NO_REASON,
      source: 'Job action',
    });
  }

  return records.sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
}

/** fc_detailing_job_actions is created lazily by the actions route, so the
 *  query is guarded — an absent table yields no rows rather than an error. */
async function loadMarkedFailedActions(range: ReportRange): Promise<ActionRow[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.VarChar(10), range.from)
    .input('to', sql.VarChar(10), range.to)
    .query(`
      IF OBJECT_ID('fc_detailing_job_actions', 'U') IS NOT NULL
        SELECT a.job_id, a.reason, a.detail, a.actor_name, a.created_at
        FROM fc_detailing_job_actions a
        JOIN fc_detailing_jobs j ON j.id = a.job_id
        WHERE a.action = 'MARKED_FAILED'
          AND j.job_date >= @from AND j.job_date <= @to
    `);
  return (result.recordset ?? []) as ActionRow[];
}

/** Job ids with at least one failure record. */
export function failedJobIds(failures: readonly FailureRecord[]): Set<string> {
  return new Set(failures.map((failure) => failure.jobId));
}
