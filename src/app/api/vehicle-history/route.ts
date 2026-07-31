import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getVehicleHistory } from '@/server/vehicleHistory';
import { VEHICLE_HISTORY_MODULE, VEHICLE_HISTORY_ROLES } from '@/server/vehicleHistory/access';
import { searchParamsRecord, timelineQuerySchema, typesOf } from '@/server/vehicleHistory/query';

/**
 * GET /api/vehicle-history?vehicle=SGX1234A&since=&before=&types=a,b,c
 *
 * One page of the vehicle's timeline, newest first, federated live across
 * every module that ever touched it. `before` is the exclusive cursor returned
 * as `nextBefore` by the previous page; null means the timeline is exhausted
 * (or `since` was reached).
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, VEHICLE_HISTORY_MODULE, { legacyRoles: VEHICLE_HISTORY_ROLES });

    const parsed = timelineQuerySchema.safeParse(searchParamsRecord(request.nextUrl.searchParams));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' },
        { status: 400 },
      );
    }

    const { vehicle, since, before, types } = parsed.data;
    const data = await getVehicleHistory({ vehicle, since, before, types: typesOf(types) });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-history] timeline failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load vehicle history' }, { status: 500 });
  }
}
