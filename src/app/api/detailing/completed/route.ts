import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { RENTAL_SECTION_SQL_LIST } from '@/lib/rentalState';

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
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = 30;
    const offset = (page - 1) * pageSize;

    const pool = await getReadPool();
    const reqList = pool.request();
    const reqCount = pool.request();

    // Completed detailing/servicing jobs only. The rental section (Open /
    // Close Rental, Safekeeping, legacy RETURNS) lives
    // on the rentals pages; recovery/breakdown (BREAKDOWN / CRSR) lives on
    // Recovery Completed.
    const dCond: string[] = [
      "j.status = 'COMPLETED'",
      `(j.time_slot IS NULL OR j.time_slot NOT IN (${RENTAL_SECTION_SQL_LIST}, 'BREAKDOWN'))`,
      "(j.detail_id IS NULL OR j.detail_id NOT LIKE 'CRSR%')",
    ];

    const bind = (name: string, value: string) => {
      reqList.input(name, sql.VarChar(100), value);
      reqCount.input(name, sql.VarChar(100), value);
    };

    if (from) {
      bind('from', from);
      dCond.push('j.job_date >= @from');
    }
    if (to) {
      bind('to', to);
      dCond.push('j.job_date <= @to');
    }
    if (search) {
      bind('q', `%${search}%`);
      dCond.push('(j.vehicle_number LIKE @q OR j.company LIKE @q OR j.job_scope LIKE @q OR j.username LIKE @q OR j.detail_id LIKE @q)');
    }
    if (pic) {
      bind('pic', `%${pic}%`);
      dCond.push('j.job_pic LIKE @pic');
    }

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
