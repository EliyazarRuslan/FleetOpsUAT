import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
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

interface SummaryPayload {
  byStatus: StatusCount[];
  byWorkshop: WorkshopLoad[];
  readySoon: ReadySoonJob[];
}

let cache: { payload: SummaryPayload; at: number } | null = null;
const CACHE_MS = 30_000;

const ACTIVE_FILTER = "status NOT IN ('COMPLETED', 'CANCELLED')";

async function loadSummary(): Promise<SummaryPayload> {
  const pool = await getReadPool();

  const [statusResult, workshopResult, readyResult] = await Promise.all([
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

  return { byStatus, byWorkshop, readySoon };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json({ success: true, data: cache.payload });
    }

    const payload = await loadSummary();
    cache = { payload, at: Date.now() };

    return NextResponse.json({ success: true, data: payload });
  } catch (error) {
    console.error('[workshop summary] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load workshop summary' },
      { status: 500 },
    );
  }
}
