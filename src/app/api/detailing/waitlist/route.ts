import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool } from '@/lib/db';

/**
 * Wait List — date-less view of all jobs parked at time_slot = 'WAITLIST'.
 * Vehicles can sit here across multiple days until promoted to a timed slot
 * on a specific date.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'detailing');

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT j.*,
        CAST(CASE WHEN EXISTS (
          SELECT 1 FROM fc_detailing_job_moves m
          WHERE m.job_id = j.id AND m.reason = 'REPL_REJECTED'
        ) THEN 1 ELSE 0 END AS bit) AS repl_rejected
      FROM fc_detailing_jobs j
      WHERE j.time_slot = 'WAITLIST'
        AND (j.status IS NULL OR j.status NOT IN ('CANCELLED', 'COMPLETED'))
      ORDER BY j.job_date ASC, j.slot_order ASC
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      jobDate: r.job_date,
      jobPic: r.job_pic,
      vehicleNumber: r.vehicle_number,
      vehicleModel: r.vehicle_model,
      replacementVehicle: r.replacement_vehicle,
      company: r.company,
      jobScope: r.job_scope,
      status: r.status,
      taskStatus: r.task_status || '',
      replRejected: Boolean(r.repl_rejected),
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
