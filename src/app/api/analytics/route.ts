import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool } from '@/lib/db';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

// In-process cache (same pattern as /api/workshop/summary). The payload is
// rebuilt at most once per CACHE_MS, so the 12 parallel aggregation queries —
// including the full-scan COUNT(*) on vehicle_events — run once per window.
let cache: { payload: Record<string, unknown>; at: number } | null = null;
const CACHE_MS = 60_000;

async function loadAnalytics(): Promise<Record<string, unknown>> {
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

  return {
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
  };
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'analytics', { legacyRoles: READ_ROLES });

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json({ success: true, data: cache.payload });
    }

    const payload = await loadAnalytics();
    cache = { payload, at: Date.now() };

    return NextResponse.json({ success: true, data: payload });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
