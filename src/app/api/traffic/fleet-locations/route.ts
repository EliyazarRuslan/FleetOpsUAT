import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { TRAFFIC_VIEW_ROLES } from '../access';
import { getReadPool } from '@/lib/db';

/**
 * GET /api/traffic/fleet-locations
 *
 * Fleet positions for the Command Center traffic map:
 *   - live: latest PHONE ping per mobile user within the last 15 minutes
 *   - heat: [lat, lon] pairs from all pings (PHONE + GEOCODED) over the
 *     last 7 days, capped at the 5000 newest — kept tiny for the heatmap.
 *
 * Responses are cached in-process for 15s (same pattern as
 * /api/traffic/live-map).
 */

interface LivePosition {
  userName: string | null;
  vehicle: string | null;
  vehicleModel: string | null;
  /** Human-readable Detail ID from the detailing job (not the internal cuid). */
  jobNumber: string | null;
  lat: number;
  lon: number;
  accuracy: number | null;
  at: string;
}

interface FleetPayload {
  live: LivePosition[];
  heat: [number, number][];
}

let cache: { payload: FleetPayload; at: number } | null = null;
const CACHE_MS = 15_000;

interface LiveRow {
  user_name: string | null;
  vehicle: string | null;
  vehicle_model: string | null;
  job_number: string | null;
  lat: number;
  lon: number;
  accuracy: number | null;
  created_at: Date;
}

interface HeatRow {
  lat: number;
  lon: number;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'traffic', { legacyRoles: TRAFFIC_VIEW_ROLES });

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json({ success: true, data: cache.payload });
    }

    const pool = await getReadPool();

    const [liveResult, heatResult] = await Promise.all([
      pool.request().query<LiveRow>(`
        SELECT
          latest.user_name,
          COALESCE(NULLIF(LTRIM(RTRIM(latest.vehicle)), ''), j.vehicle_number) AS vehicle,
          j.vehicle_model,
          NULLIF(LTRIM(RTRIM(j.detail_id)), '') AS job_number,
          latest.lat,
          latest.lon,
          latest.accuracy,
          latest.created_at
        FROM (
          SELECT user_name, vehicle, job_id, lat, lon, accuracy, created_at,
                 ROW_NUMBER() OVER (
                   PARTITION BY mobile_user_id ORDER BY created_at DESC
                 ) AS rn
          FROM fc_location_pings
          WHERE source = 'PHONE'
            AND created_at > DATEADD(MINUTE, -15, GETDATE())
        ) latest
        LEFT JOIN fc_detailing_jobs j ON j.id = latest.job_id
        WHERE latest.rn = 1
      `),
      pool.request().query<HeatRow>(`
        SELECT TOP 5000 lat, lon
        FROM fc_location_pings
        WHERE created_at > DATEADD(DAY, -7, GETDATE())
        ORDER BY created_at DESC
      `),
    ]);

    const payload: FleetPayload = {
      live: liveResult.recordset.map((row) => ({
        userName: row.user_name,
        vehicle: row.vehicle,
        vehicleModel: row.vehicle_model,
        jobNumber: row.job_number,
        lat: row.lat,
        lon: row.lon,
        accuracy: row.accuracy,
        at: row.created_at.toISOString(),
      })),
      heat: heatResult.recordset.map((row) => [row.lat, row.lon]),
    };
    cache = { payload, at: Date.now() };

    return NextResponse.json({ success: true, data: payload });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[traffic fleet-locations] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load fleet locations' },
      { status: 500 },
    );
  }
}
