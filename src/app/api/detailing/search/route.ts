import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

/**
 * Global detailing search — matches across ALL dates (the planner GET is
 * date-scoped). Lets a CCE find a vehicle/company/scope no matter which day
 * the job sits on; the client then navigates the planner to that date.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'detailing');

    const q = (new URL(request.url).searchParams.get('q') ?? '').trim();
    if (q.length < 2) {
      return NextResponse.json({ success: true, data: [] });
    }

    const pool = await getReadPool();
    const result = await pool.request()
      .input('q', sql.VarChar(100), `%${q.slice(0, 80)}%`)
      .query(`
        SELECT TOP 50
          id, CONVERT(varchar(10), job_date, 23) AS job_date, time_slot,
          vehicle_number, vehicle_model, company, job_scope, status, job_pic
        FROM fc_detailing_jobs
        WHERE vehicle_number LIKE @q OR company LIKE @q OR job_scope LIKE @q OR username LIKE @q
        ORDER BY job_date DESC, created_at DESC
      `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      jobDate: r.job_date,
      timeSlot: r.time_slot,
      vehicleNumber: r.vehicle_number,
      vehicleModel: r.vehicle_model,
      company: r.company,
      jobScope: r.job_scope,
      status: r.status,
      jobPic: r.job_pic,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[detailing-search]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
