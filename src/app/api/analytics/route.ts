import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();

    const [
      fleetCount,
      fabricCount,
      customerCount,
      jobCount,
      detailingCount,
      statusBreakdown,
      eventCount,
      vehiclesByType,
      accidentCount,
      servicingOverdue,
      jobsByType,
      jobsByStatus,
    ] = await Promise.all([
      pool.request().query('SELECT COUNT(*) AS cnt FROM fc_fleet_listing'),
      pool.request().query('SELECT COUNT(*) AS cnt FROM vehicles'),
      pool.request().query('SELECT COUNT(*) AS cnt FROM fc_customers'),
      pool.request().query('SELECT COUNT(*) AS cnt FROM jobs'),
      pool.request().query('SELECT COUNT(*) AS cnt FROM fc_detailing_jobs'),
      pool.request().query(`
        SELECT code, COUNT(*) AS cnt FROM vehicle_statuses
        WHERE is_current = 1 GROUP BY code ORDER BY cnt DESC
      `),
      pool.request().query('SELECT COUNT(*) AS cnt FROM vehicle_events'),
      pool.request().query(`
        SELECT COALESCE(vehicle_type, 'Unknown') AS type, COUNT(*) AS cnt
        FROM fc_fleet_listing GROUP BY vehicle_type ORDER BY cnt DESC
      `),
      pool.request().query('SELECT COUNT(*) AS cnt FROM fc_accident_cases'),
      pool.request().query(`
        SELECT servicing_overdue AS level, COUNT(*) AS cnt
        FROM fc_fleet_listing
        WHERE servicing_overdue IS NOT NULL AND servicing_overdue != ''
        GROUP BY servicing_overdue ORDER BY cnt DESC
      `),
      pool.request().query(`
        SELECT job_type AS type, COUNT(*) AS cnt FROM jobs
        GROUP BY job_type ORDER BY cnt DESC
      `),
      pool.request().query(`
        SELECT status, COUNT(*) AS cnt FROM jobs
        GROUP BY status ORDER BY cnt DESC
      `),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        totalVehicles: fleetCount.recordset[0]?.cnt || 0,
        fabricVehicles: fabricCount.recordset[0]?.cnt || 0,
        totalCustomers: customerCount.recordset[0]?.cnt || 0,
        totalJobs: jobCount.recordset[0]?.cnt || 0,
        totalDetailingJobs: detailingCount.recordset[0]?.cnt || 0,
        totalEvents: eventCount.recordset[0]?.cnt || 0,
        totalAccidents: accidentCount.recordset[0]?.cnt || 0,
        vehiclesByType: vehiclesByType.recordset.map((r: Record<string, unknown>) => ({ type: r.type, count: r.cnt })),
        statusBreakdown: statusBreakdown.recordset.map((r: Record<string, unknown>) => ({ code: r.code, count: r.cnt })),
        servicingOverdue: servicingOverdue.recordset.map((r: Record<string, unknown>) => ({ level: r.level, count: r.cnt })),
        jobsByType: jobsByType.recordset.map((r: Record<string, unknown>) => ({ type: r.type, count: r.cnt })),
        jobsByStatus: jobsByStatus.recordset.map((r: Record<string, unknown>) => ({ status: r.status, count: r.cnt })),
      },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
