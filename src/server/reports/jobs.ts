// Planner-job loader shared by every report.
//
// Schema notes that shape the definitions below (verified against
// fc_detailing_jobs, 2026-07-30):
//   - `status` only ever holds PENDING / IN_PROGRESS / WORKSHOP /
//     READY_RETURN / COMPLETED / CANCELLED. WORKSHOP = a CCR completed their
//     visit and the vehicle waits at the workshop for the next scope
//     assignment (which flips it back to IN_PROGRESS).
//     There is NO failed status — failure is recorded
//     per workshop visit inside workshop_scopes.failures[] and as a reasoned
//     MARKED_FAILED row in fc_detailing_job_actions (see ./failures).
//   - There is NO completed_at column. The Job Journey timeline treats
//     `updated_at` as the completion stamp for a COMPLETED job, so the
//     completion-time reports use the same rule.
import { getReadPool, sql } from '@/lib/db';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { ReportRange } from './types';
import { hoursBetween } from './range';
import { unique } from './aggregate';

/** Name used wherever a grouping key has no driver/CCR on the job. */
export const UNASSIGNED = '(unassigned)';

/** Name used wherever a grouping key has no company on the job. */
export const NO_COMPANY = '(no company)';

/** Every job report windows on the planner date, not on created_at — the
 *  planner's own boards, the carry-forward engine and the slot capacity all
 *  key off job_date, so a range means "the boards between these dates". */
export const RANGE_BASIS_NOTE =
  'Jobs are counted by scheduled planner date (job_date) inside the selected range.';

export interface JobRow {
  id: string;
  jobDate: string;
  timeSlot: string;
  status: string;
  jobType: string;
  vehicleNumber: string;
  vehicleModel: string;
  company: string;
  jobScope: string;
  jobPic: string;
  username: string;
  pickUpBy: string;
  completedBy: string;
  attendedBy: string;
  replacementVehicle: string;
  replacementDecision: string;
  detailId: string;
  createdAt: Date | null;
  updatedAt: Date | null;
  attendedAt: Date | null;
  readyReturnAt: Date | null;
  scopes: WorkshopScopePair[];
}

const JOB_COLUMNS = `
  id, CONVERT(varchar(10), job_date, 23) AS job_date, time_slot, slot_order, status, job_type,
  vehicle_number, vehicle_model, company, job_scope, job_pic, username,
  pick_up_by, completed_by, attended_by, replacement_vehicle, replacement_decision,
  detail_id, workshop_scopes, created_at, updated_at, attended_at, ready_return_at
`;

/** All planner jobs whose scheduled date falls inside the range. */
export async function loadJobs(range: ReportRange): Promise<JobRow[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.VarChar(10), range.from)
    .input('to', sql.VarChar(10), range.to)
    .query(`
      SELECT ${JOB_COLUMNS}
      FROM fc_detailing_jobs
      WHERE job_date >= @from AND job_date <= @to
      ORDER BY job_date, time_slot, slot_order
    `);
  return (result.recordset ?? []).map(mapJob);
}

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function date(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapJob(row: Record<string, unknown>): JobRow {
  return {
    id: text(row.id),
    jobDate: text(row.job_date),
    timeSlot: text(row.time_slot) || '0930',
    status: text(row.status).toUpperCase(),
    jobType: text(row.job_type),
    vehicleNumber: text(row.vehicle_number),
    vehicleModel: text(row.vehicle_model),
    company: text(row.company),
    jobScope: text(row.job_scope),
    jobPic: text(row.job_pic),
    username: text(row.username),
    pickUpBy: text(row.pick_up_by),
    completedBy: text(row.completed_by),
    attendedBy: text(row.attended_by),
    replacementVehicle: text(row.replacement_vehicle),
    replacementDecision: text(row.replacement_decision),
    detailId: text(row.detail_id),
    createdAt: date(row.created_at),
    updatedAt: date(row.updated_at),
    attendedAt: date(row.attended_at),
    readyReturnAt: date(row.ready_return_at),
    scopes: normalizeWorkshopScopes(typeof row.workshop_scopes === 'string' ? row.workshop_scopes : null),
  };
}

export type StatusBucket = 'COMPLETED' | 'CANCELLED' | 'OUTSTANDING';

/** COMPLETED / CANCELLED are terminal; everything else (PENDING,
 *  IN_PROGRESS, READY_RETURN, blank) is still owed work. */
export function statusBucket(job: JobRow): StatusBucket {
  if (job.status === 'COMPLETED') return 'COMPLETED';
  if (job.status === 'CANCELLED') return 'CANCELLED';
  return 'OUTSTANDING';
}

export function isCompleted(job: JobRow): boolean {
  return statusBucket(job) === 'COMPLETED';
}

export function isCancelled(job: JobRow): boolean {
  return statusBucket(job) === 'CANCELLED';
}

export function isOutstanding(job: JobRow): boolean {
  return statusBucket(job) === 'OUTSTANDING';
}

/** Completion instant. fc_detailing_jobs has no completed_at column, so this
 *  mirrors the Job Journey timeline and reads `updated_at` on a COMPLETED
 *  job. Later edits to a completed job move this stamp. */
export function completedAt(job: JobRow): Date | null {
  return isCompleted(job) ? job.updatedAt : null;
}

/** Hours from job creation to completion, 1dp. Null when the job isn't
 *  completed, has no creation stamp, or the pair is out of order. */
export function completionHours(job: JobRow): number | null {
  const end = completedAt(job);
  if (!end || !job.createdAt) return null;
  const hours = hoursBetween(job.createdAt, end);
  return hours >= 0 ? hours : null;
}

/** Distinct workshop-visit scopes on the job. Falls back to splitting the
 *  legacy ` · `-joined job_scope string when no pairs are stored. */
export function scopeLabels(job: JobRow): string[] {
  const fromPairs = job.scopes.flatMap((pair) => {
    const scope = pair.scope.trim();
    return scope ? [scope] : [];
  });
  if (fromPairs.length) return unique(fromPairs);
  return unique(job.jobScope.split('·').flatMap((part) => {
    const scope = part.trim();
    return scope ? [scope] : [];
  }));
}

/** First CCR named on any workshop-scope pair. */
export function firstCcr(job: JobRow): string {
  for (const pair of job.scopes) {
    const ccr = (pair.ccr ?? '').trim();
    if (ccr) return ccr;
  }
  return '';
}

/** Every distinct CCR named on the job's visits. */
export function ccrNames(job: JobRow): string[] {
  return unique(job.scopes.flatMap((pair) => {
    const ccr = (pair.ccr ?? '').trim();
    return ccr ? [ccr] : [];
  }));
}

/** Who the job is assigned to: the planner's pick-up driver, falling back to
 *  the first dispatched CCR. */
export function assignedDriver(job: JobRow): string {
  return job.pickUpBy || firstCcr(job);
}

/** Who closed the job: completed_by, falling back to the assignment. */
export function completingDriver(job: JobRow): string {
  return job.completedBy || assignedDriver(job);
}

/** Grouping key — never blank, so a driver column always has a bucket. */
export function driverKey(name: string): string {
  return name || UNASSIGNED;
}

export function companyKey(job: JobRow): string {
  return job.company || NO_COMPANY;
}

/** A job nobody is working: no pick-up driver AND no CCR on any visit. */
export function isUnassigned(job: JobRow): boolean {
  return !job.pickUpBy && ccrNames(job).length === 0;
}

/** A replacement vehicle was actually put on the job. */
export function hasReplacement(job: JobRow): boolean {
  return job.replacementVehicle.length > 0;
}
