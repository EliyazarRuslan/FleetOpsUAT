import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

type Row = {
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
  trip_allowance_total: number | null;
  approval_status: string | null;
  source: string | null;
  reopen_status: string | null;
  reopen_requested_by: string | null;
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');

    const url = new URL(request.url);
    const from = url.searchParams.get('from'); // YYYY-MM-DD
    const to = url.searchParams.get('to');     // YYYY-MM-DD
    const search = url.searchParams.get('q') || '';
    const pic = url.searchParams.get('pic') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const pageSize = 50;
    const offset = (page - 1) * pageSize;

    const pool = await getReadPool();
    const reqList = pool.request();
    const reqCount = pool.request();

    // Filters apply per-source (column names differ) but reuse the same bound
    // params across both sub-selects of the UNION.
    // Completed detailing jobs — but NOT Open Rental jobs (time_slot='RETURNS').
    // Rentals live in the Open/Close Rentals pages, not Job Completed.
    const dCond: string[] = [
      "j.status = 'COMPLETED'",
      "(j.time_slot IS NULL OR j.time_slot <> 'RETURNS')",
      // Jobs completed via Ready To Return belong here too. They also show in
      // the planner's RTR section, but only for 60 days from the stamp and
      // only on that board — this page is the archive across all dates, and
      // excluding them used to strand older ones on no page at all. (The
      // job-completed export never excluded them either.)
    ];
    const rCond: string[] = ["b.status = 'RESOLVED'"];   // closed recovery cases

    const bind = (name: string, value: string) => {
      reqList.input(name, sql.VarChar(100), value);
      reqCount.input(name, sql.VarChar(100), value);
    };

    if (from) {
      bind('from', from);
      dCond.push('j.job_date >= @from');
      rCond.push('CONVERT(date, b.resolved_at) >= @from');
    }
    if (to) {
      bind('to', to);
      dCond.push('j.job_date <= @to');
      rCond.push('CONVERT(date, b.resolved_at) <= @to');
    }
    if (search) {
      bind('q', `%${search}%`);
      dCond.push('(j.vehicle_number LIKE @q OR j.company LIKE @q OR j.job_scope LIKE @q OR j.username LIKE @q OR j.detail_id LIKE @q)');
      rCond.push('(v.vehicle_number LIKE @q OR b.customer_name LIKE @q OR b.summary LIKE @q)');
    }
    if (pic) {
      bind('pic', `%${pic}%`);
      dCond.push('j.job_pic LIKE @pic');
      rCond.push('(COALESCE(u.full_name, b.assigned_cce) LIKE @pic)');
    }

    // UNION ALL of completed detailing jobs + resolved recovery cases. Explicit
    // CASTs keep column types aligned across both sub-selects.
    const unionSql = `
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
        s.id AS submission_id,
        s.trip_allowance_total AS trip_allowance_total,
        s.approval_status AS approval_status,
        CAST('DETAILING' AS varchar(16)) AS source,
        j.reopen_status AS reopen_status,
        j.reopen_requested_by AS reopen_requested_by
      FROM fc_detailing_jobs j
      LEFT JOIN fc_runner_submissions s ON s.job_id = j.id
      WHERE ${dCond.join(' AND ')}
      UNION ALL
      SELECT
        b.id AS id,
        CONVERT(varchar(10), b.reported_at, 23) AS job_date,
        CAST(NULL AS varchar(20)) AS time_slot,
        v.vehicle_number AS vehicle_number,
        v.model AS vehicle_model,
        b.customer_name AS company,
        COALESCE(u.full_name, b.assigned_cce) AS job_pic,
        b.summary AS job_scope,
        b.recovery_team AS pick_up_by,
        CAST(NULL AS varchar(100)) AS detail_id,
        CAST(NULL AS varchar(32)) AS task_status,
        CAST(NULL AS varchar(32)) AS runner_status,
        CAST(b.resolved_at AS datetime2) AS completed_at,
        CAST(NULL AS int) AS submission_id,
        CAST(NULL AS decimal(18,2)) AS trip_allowance_total,
        CAST(NULL AS varchar(32)) AS approval_status,
        CAST('RECOVERY' AS varchar(16)) AS source,
        CAST(NULL AS nvarchar(20)) AS reopen_status,
        CAST(NULL AS nvarchar(255)) AS reopen_requested_by
      FROM breakdown_cases b
      INNER JOIN vehicles v ON v.id = b.vehicle_id
      LEFT JOIN users u ON u.id = b.assigned_to
      WHERE ${rCond.join(' AND ')}
    `;

    reqList.input('offset', sql.Int, offset);
    reqList.input('pageSize', sql.Int, pageSize);

    const [listResult, countResult] = await Promise.all([
      reqList.query<Row>(`
        SELECT * FROM (${unionSql}) t
        ORDER BY t.completed_at DESC
        OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
      `),
      reqCount.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM (${unionSql}) t`),
    ]);

    const total = countResult.recordset[0]?.cnt ?? 0;

    const rows = listResult.recordset.map((r) => ({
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
      source: r.source,
      reopenStatus: r.reopen_status,
      reopenRequestedBy: r.reopen_requested_by,
    }));

    return NextResponse.json({
      success: true,
      data: rows,
      pagination: { page, total, pages: Math.ceil(total / pageSize) },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[detailing-completed] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load completed jobs' },
      { status: 500 },
    );
  }
}
