/**
 * Crew Performance loader — per active CCR/SRT, the jobs assigned to them and
 * the jobs they finished inside the window.
 *
 * Assignment reuses the timesheet's own `loadAssignedJobsByDay` (dispatches ∪
 * workshop pairs), so this band and the incentive sheets never disagree about
 * who was on a job. Completion unions three sources — a completed dispatch, a
 * submitted detailing report, a submitted breakdown report — and the fold
 * deduplicates them by job id.
 *
 * Worked days and OT come from the timesheet, which is a whole-month artefact:
 * on a partial window they are 0 and `partial` tells the UI to hide them.
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import { foldCrew, type CrewJob, type CrewSource } from '@/lib/managementDashboard/crewFold';
import { categoryOf } from '@/lib/managementDashboard/identity';
import type { CrewPayload, Window } from '@/lib/managementDashboard/types';
import { loadAssignedJobsByDay } from '@/server/timesheet/assignments';
import { getTimesheet, listTimesheetEmployees, type TimesheetEmployeeListRow } from '@/server/timesheet/timesheet';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';
import { isWholeMonth } from './filters';
import { pLimit } from './cache';

const CONCURRENCY = 6;

interface CompletionRow {
  jobId: string | null;
  d: string | null;
  ref: string | null;
  slot: string | null;
  isBreakdown: number;
}

/** Completed dispatches ∪ detailing reports ∪ breakdown reports, with the job's identity columns. */
const COMPLETIONS_SQL = `
  SELECT DISTINCT jobId, d, ref, slot, isBreakdown FROM (
    SELECT COALESCE(bc.source_detailing_job_id, d.case_id) AS jobId,
      CONVERT(varchar(10), d.completed_at, 23) AS d,
      COALESCE(j.detail_id, bj.detail_id) AS ref,
      COALESCE(j.time_slot, bj.time_slot) AS slot,
      CASE WHEN d.case_type = 'BREAKDOWN' THEN 1 ELSE 0 END AS isBreakdown
    FROM fc_mobile_dispatches d
    LEFT JOIN breakdown_cases bc ON d.case_type = 'BREAKDOWN' AND bc.id = d.case_id
    LEFT JOIN fc_detailing_jobs j ON d.case_type = 'DETAILING' AND j.id = d.case_id
    LEFT JOIN fc_detailing_jobs bj ON bj.id = bc.source_detailing_job_id
    WHERE d.mobile_user_id = @uid AND d.status = 'COMPLETED'
      AND d.completed_at >= @from AND d.completed_at < DATEADD(day, 1, @to)
    UNION ALL
    SELECT dr.detailing_job_id,
      CONVERT(varchar(10), COALESCE(dr.detail_date, CAST(dr.submitted_at AS date)), 23),
      j.detail_id, j.time_slot, 0
    FROM detailing_reports dr
    LEFT JOIN fc_detailing_jobs j ON j.id = dr.detailing_job_id
    WHERE dr.mobile_user_id = @uid
      AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS date)) BETWEEN @from AND @to
    UNION ALL
    SELECT COALESCE(bc.source_detailing_job_id, br.breakdown_case_id),
      CONVERT(varchar(10), COALESCE(br.activation_date, CAST(br.submitted_at AS date)), 23),
      bj.detail_id, bj.time_slot, 1
    FROM breakdown_reports br
    LEFT JOIN breakdown_cases bc ON bc.id = br.breakdown_case_id
    LEFT JOIN fc_detailing_jobs bj ON bj.id = bc.source_detailing_job_id
    WHERE br.mobile_user_id = @uid
      AND COALESCE(br.activation_date, CAST(br.submitted_at AS date)) BETWEEN @from AND @to
  ) t`;

async function loadCompletions(mobileUserId: string, from: string, to: string): Promise<CrewJob[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('uid', sql.NVarChar(100), mobileUserId)
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<CompletionRow>(COMPLETIONS_SQL);
  return result.recordset.flatMap((r) =>
    r.jobId && r.d
      ? [{
          date: r.d,
          jobId: String(r.jobId),
          recovery: Number(r.isBreakdown) === 1 || categoryOf(r.ref, r.slot) === 'RECOVERY',
        }]
      : [],
  );
}

/** Jobs that ended up FAILED inside the window — intersected per crew with their assignments. */
async function loadFailedJobIds(from: string, to: string): Promise<string[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<{ id: string }>(`
      SELECT id FROM fc_detailing_jobs
      WHERE status = 'FAILED' AND updated_at >= @from AND updated_at < DATEADD(day, 1, @to)
    `);
  return result.recordset.map((r) => String(r.id));
}

/** Flatten the timesheet's per-day assignment map into one row per job-day. */
function flattenAssigned(byDay: Awaited<ReturnType<typeof loadAssignedJobsByDay>>): CrewJob[] {
  const out: CrewJob[] = [];
  for (const [date, day] of byDay) {
    for (const jobId of day.jobIds) out.push({ date, jobId, recovery: day.recoveryJobIds.has(jobId) });
  }
  return out;
}

/** Worked days and OT hours from the timesheet — whole-month windows only. */
async function loadTimesheetTotals(
  mobileUserId: string,
  month: string,
  wholeMonth: boolean,
): Promise<{ workedDays: number; otHours: number }> {
  if (!wholeMonth) return { workedDays: 0, otHours: 0 };
  const timesheet = await getTimesheet(mobileUserId, month);
  if (!timesheet) return { workedDays: 0, otHours: 0 };
  return {
    workedDays: timesheet.totals.workedDays,
    otHours: Math.round((timesheet.totals.ot15 + timesheet.totals.ot20) * 100) / 100,
  };
}

async function loadOne(
  employee: TimesheetEmployeeListRow,
  window: Window,
  failedJobIds: readonly string[],
  wholeMonth: boolean,
): Promise<CrewSource> {
  const [byDay, completed, totals] = await Promise.all([
    loadAssignedJobsByDay(employee.mobileUserId, employee.email, window.from, window.to),
    loadCompletions(employee.mobileUserId, window.from, window.to),
    loadTimesheetTotals(employee.mobileUserId, window.month, wholeMonth),
  ]);
  return {
    mobileUserId: employee.mobileUserId,
    name: employee.name,
    assigned: flattenAssigned(byDay),
    completed,
    failedJobIds: [...failedJobIds],
    workedDays: totals.workedDays,
    otHours: totals.otHours,
  };
}

/** Crew Performance payload for a resolved window. */
export async function loadCrew(window: Window): Promise<CrewPayload> {
  const wholeMonth = isWholeMonth(window);
  const [allEmployees, failedJobIds] = await Promise.all([
    listTimesheetEmployees(window.month),
    loadFailedJobIds(window.from, window.to),
  ]);
  // Test / VAPT / admin logins never rank on the leaderboard.
  const employees = withoutServiceAccounts(allEmployees, (e) => ({ email: e.email, name: e.name }));
  const limit = pLimit(CONCURRENCY);
  const sources = await Promise.all(
    employees.map((e) => limit(() => loadOne(e, window, failedJobIds, wholeMonth))),
  );
  return foldCrew(sources, window, { partial: !wholeMonth });
}
