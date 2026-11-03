/**
 * GET /api/accidents/hold?plate=SBA1234A — the booking-guard verdict for one
 * plate, for UI hints next to a plate field (spec 2026-10-23 §6).
 *
 * Module-agnostic: any signed-in staff who can book a vehicle out — create
 * Command Center jobs, or work the replacement / rental registers. Returns
 * the level, case id (for the drawer link), incident no., status and
 * severity only: no driver, customer or statement data. 404 while the flag is
 * off or the schema is missing, like every accident-management surface.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import { parseVehiclePlate } from '@/lib/vehiclePlate';
import { checkRateLimit } from '@/lib/rate-limit';
import { vehicleAccidentHold } from '@/server/accidents/bookingHold';
import { hasAccidentManagementSchema } from '@/server/accidents/schema';
import { canCreateInModule, canViewModule } from '@/server/fieldPermissions';
import { rolesOf } from '@/types/auth';

const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status });
const LOOKUP_RULE = { max: 120, windowMs: 60_000 };

async function mayBookVehicles(roles: string[]): Promise<boolean> {
  const checks = await Promise.all([
    canCreateInModule(roles, 'detailing'),
    canViewModule(roles, 'vehicle-availability'),
    canViewModule(roles, 'open-rentals'),
  ]);
  return checks.some(Boolean);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return fail(401, 'Not authenticated');
    if (!accidentSasEnabled() || !(await hasAccidentManagementSchema(await getReadPool()))) return fail(404, 'Not found');
    if (!(await mayBookVehicles(rolesOf(user)))) return fail(403, 'Insufficient permissions');
    const limit = await checkRateLimit(`accident-hold:${user.userId}`, LOOKUP_RULE);
    if (!limit.allowed) return fail(429, 'Too many requests — try again shortly');

    const plate = parseVehiclePlate(request.nextUrl.searchParams.get('plate'));
    if (!plate) return fail(400, 'Enter a valid vehicle plate');
    const hold = await vehicleAccidentHold(plate);
    return NextResponse.json({ success: true, data: hold });
  } catch (error) {
    console.error('[accidents hold] lookup failed:', error);
    return fail(500, 'Could not check the accident hold');
  }
}
