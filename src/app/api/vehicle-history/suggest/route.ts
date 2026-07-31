import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { suggestVehicles } from '@/server/vehicleHistory';
import { VEHICLE_HISTORY_MODULE, VEHICLE_HISTORY_ROLES } from '@/server/vehicleHistory/access';
import { searchParamsRecord, suggestQuerySchema } from '@/server/vehicleHistory/query';

/**
 * GET /api/vehicle-history/suggest?q=SGX
 *
 * Top ten plate matches across both vehicle masters, prefix matches first.
 * Empty `q` returns an empty list rather than the whole fleet.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, VEHICLE_HISTORY_MODULE, { legacyRoles: VEHICLE_HISTORY_ROLES });

    const parsed = suggestQuerySchema.safeParse(searchParamsRecord(request.nextUrl.searchParams));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' },
        { status: 400 },
      );
    }

    const data = await suggestVehicles(parsed.data.q);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-history] suggest failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to search vehicles' }, { status: 500 });
  }
}
