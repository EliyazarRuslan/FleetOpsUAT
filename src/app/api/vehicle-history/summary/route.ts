import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getVehicleHistorySummary } from '@/server/vehicleHistory';
import { VEHICLE_HISTORY_MODULE, VEHICLE_HISTORY_ROLES } from '@/server/vehicleHistory/access';
import { searchParamsRecord, summaryQuerySchema } from '@/server/vehicleHistory/query';

/**
 * GET /api/vehicle-history/summary?vehicle=SGX1234A
 *
 * Header for the timeline: the vehicle as both masters know it, all-time
 * counts per event type, and the date its record starts. `vehicle` comes back
 * null for a plate neither master holds — its history rows can still exist,
 * so the counts are real either way.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, VEHICLE_HISTORY_MODULE, { legacyRoles: VEHICLE_HISTORY_ROLES });

    const parsed = summaryQuerySchema.safeParse(searchParamsRecord(request.nextUrl.searchParams));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' },
        { status: 400 },
      );
    }

    const data = await getVehicleHistorySummary(parsed.data.vehicle);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-history] summary failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load vehicle summary' }, { status: 500 });
  }
}
