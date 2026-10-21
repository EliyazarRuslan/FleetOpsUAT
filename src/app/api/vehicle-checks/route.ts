import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { VEHICLE_CHECKS_MODULE, VEHICLE_CHECKS_ROLES } from '@/server/vehicleCondition/access';
import { listVehicleChecks, vehicleChecksQuerySchema } from '@/server/vehicleCondition/staffList';

/**
 * GET /api/vehicle-checks?plate&chassis&agreement&from&to&role&newDamage=1&page
 *
 * Admin search over vehicle condition captures, newest first, 50 per page.
 * Gate: `vehicle-checks` module view; legacy mode allows VEHICLE_CHECKS_ROLES
 * (= Vehicle History's allowlist — field roles ccr / srt / driver and finance
 * are out). `plate` matches anywhere in the normalised plate (both sides
 * upper-cased, spaces removed). `newDamage=1` = check-ins with NEW marks.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, VEHICLE_CHECKS_MODULE, { legacyRoles: VEHICLE_CHECKS_ROLES });
    const parsed = vehicleChecksQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' }, { status: 400 });
    }
    return NextResponse.json({ success: true, data: await listVehicleChecks(parsed.data) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-checks] list failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load vehicle checks' }, { status: 500 });
  }
}
