import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { VEHICLE_CHECKS_MODULE, VEHICLE_CHECKS_ROLES } from '@/server/vehicleCondition/access';
import { getVehicleCheckDetail } from '@/server/vehicleCondition/staffDetail';

/**
 * GET /api/vehicle-checks/[conditionId] — one condition capture for the admin
 * drawer: marks, photos (stamped; originals only via the staff original
 * route), readings, baseline summary, compare, voucher signatures (names +
 * times) and the PDF link. Same gate as the list.
 */
const idSchema = z.uuid({ version: 'v4' });

export async function GET(request: NextRequest, { params }: { params: Promise<{ conditionId: string }> }) {
  try {
    await requireModuleView(request, VEHICLE_CHECKS_MODULE, { legacyRoles: VEHICLE_CHECKS_ROLES });
    const parsed = idSchema.safeParse((await params).conditionId);
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid condition id' }, { status: 400 });
    const detail = await getVehicleCheckDetail(parsed.data);
    if (!detail) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    return NextResponse.json({ success: true, data: detail });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-checks] detail failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load vehicle check' }, { status: 500 });
  }
}
