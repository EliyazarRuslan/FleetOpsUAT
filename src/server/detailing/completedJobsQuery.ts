/**
 * SQL + row mapping for GET /api/detailing/completed (the /job-completed page).
 *
 * fc_runner_submissions is unique on (job_id, mobile_user_id) since
 * scripts/allow-per-ccr-runner-claims.ts, so a job worked by two CCRs has two
 * claim rows. A plain LEFT JOIN would list that job twice (duplicate React keys,
 * inflated totals). Claims are therefore collapsed per job with OUTER APPLY:
 *
 *   - submission_id         = MIN(id)  (the first claim filed; drill-down target)
 *   - trip_allowance_total  = SUM over all CCR claims
 *   - submission_count      = number of claim rows
 *   - approval_status       = the least-advanced status across the claims:
 *                             PENDING (or NULL) > REJECTED > APPROVED. So a job is
 *                             only shown APPROVED once every CCR claim is approved,
 *                             and any outstanding claim keeps it PENDING.
 *
 * Rows sort on (completed_at, id): bulk updates leave ties on updated_at,
 * and OFFSET paging over a non-unique sort can show a job on two pages.
 *
 * `whereSql` must be built from constant fragments and @named params only.
 */

import { requesterDisplaySql, requesterJoinSql } from '@/server/userDisplaySql';

export type CompletedJobRow = {
  id: string;
  job_date: string | null;
  time_slot: string | null;
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  job_pic: string | null;
  job_scope: string | null;
  pick_up_by: string | null;
  detail_id: string | null;
  task_status: string | null;
  runner_status: string | null;
  completed_at: Date | string | null;
  submission_id: number | null;
  trip_allowance_total: number | string | null;
  approval_status: string | null;
  submission_count: number | null;
  source: string | null;
  reopen_status: string | null;
  reopen_requested_by: string | null;
};

export function buildCompletedJobsSql(whereSql: string): { listSql: string; countSql: string } {
  const listSql = `
    SELECT * FROM (
    SELECT
      j.id AS id,
      CONVERT(varchar(10), j.job_date, 23) AS job_date,
      j.time_slot AS time_slot,
      j.vehicle_number AS vehicle_number,
      j.vehicle_model AS vehicle_model,
      j.company AS company,
      j.job_pic AS job_pic,
      j.job_scope AS job_scope,
      j.pick_up_by AS pick_up_by,
      j.detail_id AS detail_id,
      j.task_status AS task_status,
      j.runner_status AS runner_status,
      CAST(j.updated_at AS datetime2) AS completed_at,
      s.submission_id AS submission_id,
      s.trip_allowance_total AS trip_allowance_total,
      s.approval_status AS approval_status,
      COALESCE(s.submission_count, 0) AS submission_count,
      CAST('DETAILING' AS varchar(16)) AS source,
      j.reopen_status AS reopen_status,
      ${requesterDisplaySql('j.reopen_requested_by', 'ru')} AS reopen_requested_by
    FROM fc_detailing_jobs j
    ${requesterJoinSql('j.reopen_requested_by', 'ru')}
    OUTER APPLY (
      SELECT
        MIN(rs.id) AS submission_id,
        SUM(rs.trip_allowance_total) AS trip_allowance_total,
        COUNT(*) AS submission_count,
        CASE MIN(CASE rs.approval_status
                   WHEN 'PENDING' THEN 0
                   WHEN 'REJECTED' THEN 1
                   WHEN 'APPROVED' THEN 2
                   ELSE CASE WHEN rs.approval_status IS NULL THEN 0 ELSE 3 END
                 END)
          WHEN 0 THEN 'PENDING'
          WHEN 1 THEN 'REJECTED'
          WHEN 2 THEN 'APPROVED'
          ELSE MAX(rs.approval_status)
        END AS approval_status
      FROM fc_runner_submissions rs
      WHERE rs.job_id = j.id
      HAVING COUNT(*) > 0
    ) s
    WHERE ${whereSql}
    ) t
    ORDER BY t.completed_at DESC, t.id DESC
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
  `;

  const countSql = `SELECT COUNT(*) AS cnt FROM fc_detailing_jobs j WHERE ${whereSql}`;

  return { listSql, countSql };
}

export function mapCompletedJobRow(r: CompletedJobRow) {
  return {
    id: r.id,
    jobDate: r.job_date,
    timeSlot: r.time_slot,
    vehicleNumber: r.vehicle_number,
    vehicleModel: r.vehicle_model,
    company: r.company,
    jobPic: r.job_pic,
    jobScope: r.job_scope,
    pickUpBy: r.pick_up_by,
    detailId: r.detail_id,
    taskStatus: r.task_status,
    runnerStatus: r.runner_status,
    completedAt: r.completed_at instanceof Date ? r.completed_at.toISOString() : r.completed_at,
    submissionId: r.submission_id,
    tripAllowanceTotal: r.trip_allowance_total != null ? Number(r.trip_allowance_total) : null,
    claimApprovalStatus: r.approval_status,
    submissionCount: Number(r.submission_count ?? 0),
    source: r.source,
    reopenStatus: r.reopen_status,
    reopenRequestedBy: r.reopen_requested_by,
  };
}
