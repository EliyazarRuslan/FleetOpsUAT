import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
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
  updated_at: Date | string | null;
  submission_id: number | null;
  trip_allowance_total: number | null;
  approval_status: string | null;
};

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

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
    const conditions: string[] = ["j.status = 'COMPLETED'"];

    if (from) {
      reqList.input('from', sql.VarChar(10), from);
      reqCount.input('from', sql.VarChar(10), from);
      conditions.push('j.job_date >= @from');
    }
    if (to) {
      reqList.input('to', sql.VarChar(10), to);
      reqCount.input('to', sql.VarChar(10), to);
      conditions.push('j.job_date <= @to');
    }
    if (search) {
      reqList.input('q', sql.VarChar(100), `%${search}%`);
      reqCount.input('q', sql.VarChar(100), `%${search}%`);
      conditions.push('(j.vehicle_number LIKE @q OR j.company LIKE @q OR j.job_scope LIKE @q OR j.username LIKE @q OR j.detail_id LIKE @q)');
    }
    if (pic) {
      reqList.input('pic', sql.VarChar(100), `%${pic}%`);
      reqCount.input('pic', sql.VarChar(100), `%${pic}%`);
      conditions.push('j.job_pic LIKE @pic');
    }

    const whereSql = `WHERE ${conditions.join(' AND ')}`;
    reqList.input('offset', sql.Int, offset);
    reqList.input('pageSize', sql.Int, pageSize);

    const [listResult, countResult] = await Promise.all([
      reqList.query<Row>(`
        SELECT j.id, j.job_date, j.time_slot, j.vehicle_number, j.vehicle_model,
               j.company, j.job_pic, j.job_scope, j.pick_up_by, j.detail_id,
               j.task_status, j.runner_status, j.updated_at,
               s.id AS submission_id, s.trip_allowance_total, s.approval_status
        FROM fc_detailing_jobs j
        LEFT JOIN fc_runner_submissions s ON s.job_id = j.id
        ${whereSql}
        ORDER BY j.updated_at DESC, j.job_date DESC
        OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
      `),
      reqCount.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM fc_detailing_jobs j ${whereSql}`),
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
      completedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at,
      submissionId: r.submission_id,
      tripAllowanceTotal: r.trip_allowance_total != null ? Number(r.trip_allowance_total) : null,
      claimApprovalStatus: r.approval_status,
    }));

    return NextResponse.json({
      success: true,
      data: rows,
      pagination: { page, total, pages: Math.ceil(total / pageSize) },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
