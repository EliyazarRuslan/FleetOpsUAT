import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';

/**
 * Wait List — date-less view of all jobs parked at time_slot = 'WAITLIST'.
 * Vehicles can sit here across multiple days until promoted to a timed slot
 * on a specific date.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT *
      FROM fc_detailing_jobs
      WHERE time_slot = 'WAITLIST'
        AND (status IS NULL OR status NOT IN ('CANCELLED', 'COMPLETED'))
      ORDER BY job_date ASC, slot_order ASC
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
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
