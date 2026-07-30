import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { WORKSHOP_WRITE_ROLES } from '../access';
import { getReadPool } from '@/lib/db';

/**
 * GET /api/workshop/summary
 *
 * Aggregate band for the Workshop dashboard:
 *   - byStatus:   non-CANCELLED job counts grouped by status
 *   - byWorkshop: active (not COMPLETED/CANCELLED) count + avg days in
 *                 workshop per workshop_name
 *   - readySoon:  active jobs estimated ready within 3 days (or overdue),
 *                 soonest first, top 8
 *   - byCce:      active count + avg days in workshop per CCE owner
 *   - byVehicle:  top 20 active jobs by days-in, longest-waiting first
 *   - nextJobs:   active jobs with a planned next workshop job
 *
 * Responses are cached in-process for 30s (same pattern as
 * /api/traffic/live-map).
 */

interface StatusCount {
  status: string;
  count: number;
}

interface WorkshopLoad {
  workshopName: string;
  active: number;
  avgDays: number;
}

interface ReadySoonJob {
  id: string;
  vehicleNumber: string;
  workshopName: string;
  estimatedReadyAt: string;
}

interface CceLoad {
  cce: string;
  active: number;
  avgDays: number;
}

interface VehicleLoad {
  vehicleNumber: string;
  model: string;
  status: string;
  repairType: string;
  daysIn: number;
  estimatedReadyAt: string | null;
  nextWorkshopJob: string | null;
}

interface NextJob {
  vehicleNumber: string;
  nextWorkshopJob: string;
  estimatedReadyAt: string | null;
}

interface SummaryPayload {
  byStatus: StatusCount[];
  byWorkshop: WorkshopLoad[];
  readySoon: ReadySoonJob[];
  byCce: CceLoad[];
  byVehicle: VehicleLoad[];
  nextJobs: NextJob[];
}

let cache: { payload: SummaryPayload; at: number } | null = null;
const CACHE_MS = 30_000;

const ACTIVE_FILTER = "status NOT IN ('COMPLETED', 'CANCELLED')";

async function loadSummary(): Promise<SummaryPayload> {
  const pool = await getReadPool();

  const [
    statusResult,
    workshopResult,
    readyResult,
    cceResult,
    vehicleResult,
    nextJobsResult,
  ] = await Promise.all([
    pool.request().query(`
      SELECT status, COUNT(*) AS count
      FROM workshop_jobs
      WHERE status <> 'CANCELLED'
      GROUP BY status
      ORDER BY count DESC
    `),
    pool.request().query(`
      SELECT workshop_name,
             COUNT(*) AS active,
             AVG(DATEDIFF(day, checked_in_at, GETDATE())) AS avg_days
      FROM workshop_jobs
      WHERE ${ACTIVE_FILTER}
      GROUP BY workshop_name
      ORDER BY active DESC, workshop_name ASC
    `),
    pool.request().query(`
      SELECT TOP 8 wj.id, v.vehicle_number, wj.workshop_name, wj.estimated_ready_at
      FROM workshop_jobs wj
      INNER JOIN vehicles v ON v.id = wj.vehicle_id
      WHERE wj.${ACTIVE_FILTER}
        AND wj.estimated_ready_at IS NOT NULL
        AND wj.estimated_ready_at <= DATEADD(day, 3, GETDATE())
      ORDER BY wj.estimated_ready_at ASC
    `),
    pool.request().query(`
      SELECT ISNULL(v.cce_owner, 'Unassigned') AS cce,
             COUNT(*) AS active,
             AVG(DATEDIFF(day, wj.checked_in_at, GETDATE())) AS avg_days
      FROM workshop_jobs wj
      INNER JOIN vehicles v ON v.id = wj.vehicle_id
      WHERE wj.${ACTIVE_FILTER}
      GROUP BY v.cce_owner
      ORDER BY active DESC
    `),
    pool.request().query(`
      SELECT TOP 20 v.vehicle_number, v.model, wj.status, wj.repair_type,
             DATEDIFF(day, wj.checked_in_at, GETDATE()) AS days_in,
             wj.estimated_ready_at, wj.next_workshop_job
      FROM workshop_jobs wj
      INNER JOIN vehicles v ON v.id = wj.vehicle_id
      WHERE wj.${ACTIVE_FILTER}
      ORDER BY days_in DESC
    `),
    pool.request().query(`
      SELECT TOP 50 v.vehicle_number, wj.next_workshop_job, wj.estimated_ready_at
      FROM workshop_jobs wj
      INNER JOIN vehicles v ON v.id = wj.vehicle_id
      WHERE wj.next_workshop_job IS NOT NULL
        AND wj.next_workshop_job <> ''
        AND wj.status NOT IN ('CANCELLED')
      ORDER BY wj.estimated_ready_at ASC
    `),
  ]);

  const byStatus: StatusCount[] = statusResult.recordset.map(
    (r: Record<string, unknown>) => ({
      status: String(r.status),
      count: Number(r.count),
    }),
  );

  const byWorkshop: WorkshopLoad[] = workshopResult.recordset.map(
    (r: Record<string, unknown>) => ({
      workshopName: String(r.workshop_name),
      active: Number(r.active),
      avgDays: Number(r.avg_days ?? 0),
    }),
  );

  const readySoon: ReadySoonJob[] = readyResult.recordset.map(
    (r: Record<string, unknown>) => ({
      id: String(r.id),
      vehicleNumber: String(r.vehicle_number),
      workshopName: String(r.workshop_name),
      estimatedReadyAt: new Date(r.estimated_ready_at as string).toISOString(),
    }),
  );

  const byCce: CceLoad[] = cceResult.recordset.map(
    (r: Record<string, unknown>) => ({
      cce: String(r.cce),
      active: Number(r.active),
      avgDays: Number(r.avg_days ?? 0),
    }),
  );

  const byVehicle: VehicleLoad[] = vehicleResult.recordset.map(
    (r: Record<string, unknown>) => ({
      vehicleNumber: String(r.vehicle_number),
      model: String(r.model),
      status: String(r.status),
      repairType: String(r.repair_type),
      daysIn: Number(r.days_in ?? 0),
      estimatedReadyAt: r.estimated_ready_at
        ? new Date(r.estimated_ready_at as string).toISOString()
        : null,
      nextWorkshopJob: r.next_workshop_job ? String(r.next_workshop_job) : null,
    }),
  );

  const nextJobs: NextJob[] = nextJobsResult.recordset.map(
    (r: Record<string, unknown>) => ({
      vehicleNumber: String(r.vehicle_number),
      nextWorkshopJob: String(r.next_workshop_job),
      estimatedReadyAt: r.estimated_ready_at
        ? new Date(r.estimated_ready_at as string).toISOString()
        : null,
    }),
  );

  return { byStatus, byWorkshop, readySoon, byCce, byVehicle, nextJobs };
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: WORKSHOP_WRITE_ROLES });

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json({ success: true, data: cache.payload });
    }

    const payload = await loadSummary();
    cache = { payload, at: Date.now() };

    return NextResponse.json({ success: true, data: payload });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workshop summary] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load workshop summary' },
      { status: 500 },
    );
  }
}
