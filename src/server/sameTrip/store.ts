// Same Trip link storage: jobs that are one physical trip share a
// fc_detailing_jobs.same_trip_id (see schema.ts). Writes take a transaction (or
// any `{ request }` source) so the caller owns commit/rollback; reads default
// to whatever executor the caller passes (use getReadPool()). Every value is a
// bound parameter. The column must exist (hasSameTripColumn) — callers gate on it.
import { randomUUID } from 'node:crypto';
import { sql } from '@/lib/db';
import { likePattern } from '@/server/claims/visitDay';
import { hasSameTripColumn } from './schema';

type Executor = { request: () => sql.Request };

export const MAX_TRIP_JOBS = 4;
const CANDIDATE_WINDOW_DAYS = 7;
const CANDIDATE_LIMIT = 20;

export type SameTripErrorCode = 'NOT_FOUND' | 'SELF' | 'OTHER_COMPANY' | 'CANCELLED' | 'CAP' | 'UNAVAILABLE';

export class SameTripError extends Error {
  constructor(public readonly code: SameTripErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'SameTripError';
  }
}

export interface TripJob {
  id: string;
  vehicleNumber: string | null;
  jobScope: string | null;
  status: string | null;
  /** The job's board date, yyyy-MM-dd. */
  date: string | null;
  ccr: string | null;
}

export interface Trip {
  tripId: string;
  jobs: TripJob[];
}

export interface LinkCandidate extends TripJob {
  company: string | null;
  sameTripId: string | null;
  /** Vehicle model and board time slot — the picker shows them so the office picks the right car. */
  model: string | null;
  timeSlot: string | null;
}

interface JobSqlRow {
  id: string;
  vehicle_number: string | null;
  job_scope: string | null;
  status: string | null;
  job_date: string | null;
  ccr: string | null;
  company?: string | null;
  same_trip_id?: string | null;
  vehicle_model?: string | null;
  time_slot?: string | null;
}

const JOB_COLS = `id, vehicle_number, job_scope, status, CONVERT(varchar(10), job_date, 23) AS job_date,
  COALESCE(completed_by, attended_by) AS ccr`;

const toJob = (r: JobSqlRow): TripJob => ({
  id: r.id, vehicleNumber: r.vehicle_number, jobScope: r.job_scope, status: r.status, date: r.job_date, ccr: r.ccr,
});

/** Same non-blank company, trimmed and case-insensitive. */
const sameCompany = (a: string | null, b: string | null) => {
  const x = (a ?? '').trim().toLowerCase();
  return x !== '' && x === (b ?? '').trim().toLowerCase();
};

const isCancelled = (status: string | null | undefined) => (status ?? '').trim().toUpperCase() === 'CANCELLED';

/** A trip id is its own opaque value, never a job id (a job can leave its trip). */
export const newTripId = (): string => `trip_${randomUUID()}`;

/** The trip a job belongs to with all its members; null when unlinked / not set up. */
export async function loadTrip(pool: Executor, jobId: string): Promise<Trip | null> {
  if (!(await hasSameTripColumn(pool))) return null;
  const r = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<JobSqlRow>(`
      SELECT ${JOB_COLS}, same_trip_id
      FROM fc_detailing_jobs
      WHERE same_trip_id = (SELECT same_trip_id FROM fc_detailing_jobs WHERE id = @id AND same_trip_id IS NOT NULL)
      ORDER BY job_date, id`);
  const first = r.recordset[0];
  if (!first?.same_trip_id) return null;
  return { tripId: first.same_trip_id, jobs: r.recordset.map(toJob) };
}

/** Jobs of the same company within +-7 days that this job could be linked to. */
export async function linkCandidates(pool: Executor, jobId: string, q?: string): Promise<LinkCandidate[]> {
  if (!(await hasSameTripColumn(pool))) return [];
  const term = q?.trim();
  const r = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('q', sql.NVarChar(200), term ? likePattern(term) : null)
    .query<JobSqlRow>(`
      SELECT TOP ${CANDIDATE_LIMIT}
        c.id, c.vehicle_number, c.job_scope, c.status, c.company, c.same_trip_id,
        c.vehicle_model, c.time_slot,
        CONVERT(varchar(10), c.job_date, 23) AS job_date,
        COALESCE(c.completed_by, c.attended_by) AS ccr
      FROM fc_detailing_jobs b
      JOIN fc_detailing_jobs c
        ON LOWER(LTRIM(RTRIM(c.company))) = LOWER(LTRIM(RTRIM(b.company)))
      WHERE b.id = @id
        AND LTRIM(RTRIM(ISNULL(b.company, ''))) <> ''
        AND c.id <> b.id
        AND UPPER(LTRIM(RTRIM(ISNULL(c.status, '')))) <> 'CANCELLED'
        AND c.job_date BETWEEN DATEADD(day, -${CANDIDATE_WINDOW_DAYS}, b.job_date) AND DATEADD(day, ${CANDIDATE_WINDOW_DAYS}, b.job_date)
        AND (@q IS NULL OR c.vehicle_number LIKE @q ESCAPE '\\')
      ORDER BY ABS(DATEDIFF(day, b.job_date, c.job_date)), c.id`);
  return r.recordset.map((row) => ({
    ...toJob(row),
    company: row.company ?? null,
    sameTripId: row.same_trip_id ?? null,
    model: row.vehicle_model ?? null,
    timeSlot: row.time_slot ?? null,
  }));
}

/**
 * Link `jobId` (and its whole group) to `otherJobId`'s trip: everyone ends up
 * under the other job's trip id; when it had none a fresh trip id is minted.
 * Run inside a transaction; rows are locked while the cap is checked.
 */
export async function linkJobs(
  tx: Executor,
  jobId: string,
  otherJobId: string,
): Promise<{ tripId: string; jobIds: string[] }> {
  if (!(await hasSameTripColumn(tx))) throw new SameTripError('UNAVAILABLE');
  if (jobId === otherJobId) throw new SameTripError('SELF');
  const pair = await tx
    .request()
    .input('a', sql.NVarChar(100), jobId)
    .input('b', sql.NVarChar(100), otherJobId)
    .query<JobSqlRow>(`
      SELECT id, company, status, same_trip_id FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK)
      WHERE id IN (@a, @b)`);
  const x = pair.recordset.find((r) => r.id === jobId);
  const y = pair.recordset.find((r) => r.id === otherJobId);
  if (!x || !y) throw new SameTripError('NOT_FOUND');
  if (!sameCompany(x.company ?? null, y.company ?? null)) throw new SameTripError('OTHER_COMPANY');
  if (isCancelled(x.status) || isCancelled(y.status)) throw new SameTripError('CANCELLED');

  const tripId = y.same_trip_id ?? newTripId();
  // Bind only the trip ids that exist: a NULL parameter under HOLDLOCK would
  // range-lock the index's NULL keys (nearly every job) for the transaction.
  const groupIds = [...new Set([x.same_trip_id, y.same_trip_id].filter((t): t is string => !!t))];
  const memberReq = tx
    .request()
    .input('a', sql.NVarChar(100), jobId)
    .input('b', sql.NVarChar(100), otherJobId);
  groupIds.forEach((t, i) => memberReq.input(`t${i}`, sql.NVarChar(100), t));
  const groupFilter = groupIds.length > 0
    ? ` OR same_trip_id IN (${groupIds.map((_, i) => `@t${i}`).join(', ')})`
    : '';
  const members = await memberReq.query<{ id: string }>(`
      SELECT id FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK)
      WHERE id IN (@a, @b)${groupFilter}`);
  const ids = [...new Set(members.recordset.map((r) => r.id))];
  if (x.same_trip_id && x.same_trip_id === y.same_trip_id) return { tripId, jobIds: ids };
  if (ids.length > MAX_TRIP_JOBS) throw new SameTripError('CAP', `A trip holds at most ${MAX_TRIP_JOBS} jobs.`);

  await setTrip(tx, ids, tripId);
  return { tripId, jobIds: ids };
}

async function setTrip(tx: Executor, ids: readonly string[], tripId: string | null): Promise<void> {
  const req = tx.request().input('trip', sql.NVarChar(100), tripId);
  ids.forEach((id, i) => req.input(`id${i}`, sql.NVarChar(100), id));
  await req.query(`
    UPDATE fc_detailing_jobs SET same_trip_id = @trip
    WHERE id IN (${ids.map((_, i) => `@id${i}`).join(', ')})`);
}

/** Clear one job's link; a trip left with a single job is dissolved too. */
export async function unlinkJob(tx: Executor, jobId: string): Promise<{ cleared: string[] }> {
  if (!(await hasSameTripColumn(tx))) throw new SameTripError('UNAVAILABLE');
  const cur = await tx
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ same_trip_id: string | null }>(
      'SELECT same_trip_id FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK) WHERE id = @id',
    );
  const tripId = cur.recordset[0]?.same_trip_id ?? null;
  if (!tripId) return { cleared: [] };
  await tx
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query('UPDATE fc_detailing_jobs SET same_trip_id = NULL WHERE id = @id');
  const left = await tx
    .request()
    .input('trip', sql.NVarChar(100), tripId)
    .query<{ id: string }>('SELECT id FROM fc_detailing_jobs WITH (UPDLOCK) WHERE same_trip_id = @trip');
  const cleared = [jobId];
  if (left.recordset.length === 1) {
    const only = left.recordset[0].id;
    await tx
      .request()
      .input('id', sql.NVarChar(100), only)
      .query('UPDATE fc_detailing_jobs SET same_trip_id = NULL WHERE id = @id');
    cleared.push(only);
  }
  return { cleared };
}
