/**
 * Daily Jobs loader — `fc_detailing_jobs` for the window, plus the previous
 * month for the completion-rate delta on the hero band.
 *
 * The window query deliberately also returns every OPEN job regardless of date:
 * `hero.openBacklog` is a live pipeline count, not a windowed one. Those extra
 * rows fall outside `bucketKeys`, so the fold ignores them for the chart.
 * Category filtering happens in TS (`categoryOf`) because the identity spans
 * two columns; only literals reach the SQL.
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import { foldJobs, type JobSource } from '@/lib/managementDashboard/jobsFold';
import type { DailyJobsPayload, Window } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { previousMonthOf } from '@/server/timesheet/pulse';
import { monthBounds } from './filters';
import { RENTAL_SECTION_SQL_LIST } from '@/lib/rentalState';

interface JobQueryRow {
  id: string;
  ref: string | null;
  slot: string | null;
  status: string | null;
  createdAt: string;
  updatedAt: string;
  vehicle: string | null;
  company: string | null;
  cce: string | null;
  cceEmail: string | null;
  crew: string | null;
}

/** Columns every jobs query returns — the CCE creator resolves through the JOB_CREATED action. */
const JOB_COLUMNS = `
  j.id, j.detail_id AS ref, j.time_slot AS slot, j.status,
  CONVERT(varchar(10), j.created_at, 23) AS createdAt,
  CONVERT(varchar(10), j.updated_at, 23) AS updatedAt,
  j.vehicle_number AS vehicle, j.company,
  COALESCE(u.full_name, a.actor_name, j.job_pic) AS cce,
  a.actor_email AS cceEmail`;

const JOB_FROM = `
  FROM fc_detailing_jobs j
  OUTER APPLY (
    SELECT TOP 1 actor_email, actor_name FROM fc_detailing_job_actions x
    WHERE x.job_id = j.id AND x.action = 'JOB_CREATED' ORDER BY x.created_at
  ) a
  LEFT JOIN users u ON LOWER(u.email) = LOWER(a.actor_email)`;

const JOB_GROUP_BY = `
  GROUP BY j.id, j.detail_id, j.time_slot, j.status, j.created_at, j.updated_at,
    j.vehicle_number, j.company, u.full_name, a.actor_name, a.actor_email, j.job_pic`;

/** Jobs created in the window, or completed in it, or still open at any date. */
const WINDOW_OR_OPEN = `
  (j.created_at >= @from AND j.created_at < DATEADD(day, 1, @to))
  OR (j.status = 'COMPLETED' AND j.updated_at >= @from AND j.updated_at < DATEADD(day, 1, @to))
  OR j.status IN ('PENDING','IN_PROGRESS','WORKSHOP','READY_RETURN') OR j.status IS NULL`;

/** Jobs created in the window, or completed in it — no open backlog. */
const WINDOW_ONLY = `
  (j.created_at >= @from AND j.created_at < DATEADD(day, 1, @to))
  OR (j.status = 'COMPLETED' AND j.updated_at >= @from AND j.updated_at < DATEADD(day, 1, @to))`;

const toSource = (r: JobQueryRow): JobSource => ({
  id: String(r.id),
  ref: r.ref == null ? null : String(r.ref),
  slot: r.slot == null ? null : String(r.slot),
  status: r.status == null ? null : String(r.status),
  createdAt: r.createdAt,
  updatedAt: r.updatedAt ?? r.createdAt,
  vehicle: r.vehicle == null ? null : String(r.vehicle),
  company: r.company == null ? null : String(r.company),
  cce: r.cce == null ? null : String(r.cce),
  crew: String(r.crew ?? '').split('|').map((s) => s.trim()).filter(Boolean),
});

/** The window's jobs with their dispatched crew names, plus the open backlog. */
export async function loadJobSources(from: string, to: string): Promise<JobSource[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<JobQueryRow>(`
      SELECT ${JOB_COLUMNS},
        STRING_AGG(COALESCE(NULLIF(mu.full_name, ''), mu.email), '|') AS crew
      ${JOB_FROM}
      LEFT JOIN fc_mobile_dispatches d
        ON d.case_type = 'DETAILING' AND d.case_id = j.id AND d.status <> 'CANCELLED'
      LEFT JOIN mobile_users mu ON mu.id = d.mobile_user_id
      WHERE (j.time_slot IS NULL OR j.time_slot NOT IN (${RENTAL_SECTION_SQL_LIST})) AND (${WINDOW_OR_OPEN})
      ${JOB_GROUP_BY}
    `);
  return result.recordset.map(toSource);
}

/**
 * The window's jobs without the crew join — enough for counts and the CCE
 * leaderboard, and cheap enough to run for a comparison month.
 */
export async function loadJobBasics(from: string, to: string): Promise<Array<JobSource & { cceEmail: string | null }>> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<JobQueryRow>(`
      SELECT ${JOB_COLUMNS}, CAST(NULL AS nvarchar(4000)) AS crew
      ${JOB_FROM}
      WHERE (j.time_slot IS NULL OR j.time_slot NOT IN (${RENTAL_SECTION_SQL_LIST})) AND (${WINDOW_ONLY})
      ${JOB_GROUP_BY}
    `);
  return result.recordset.map((r) => ({
    ...toSource(r),
    cceEmail: r.cceEmail == null ? null : String(r.cceEmail),
  }));
}

/** Daily Jobs payload for a resolved window. */
export async function loadDailyJobs(window: Window): Promise<DailyJobsPayload> {
  const previous = previousMonthOf(window.month);
  const prevBounds = monthBounds(previous);
  const [rows, prevRows] = await Promise.all([
    loadJobSources(window.from, window.to),
    loadJobBasics(prevBounds.from, prevBounds.to),
  ]);
  return foldJobs(rows, window, todaySg(), prevRows);
}
