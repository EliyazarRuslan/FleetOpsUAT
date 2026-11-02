import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { vehicleStatusSchema } from '@/lib/damageBilling/assessmentSchemas';
import { damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';
import { confirmVehicleStatus } from '@/server/damageBilling/vehicleFollowUp';

/**
 * POST /api/damage-assessments/[id]/vehicle-status { rowVersion, status } —
 * confirm Available / Pending Repair on the availability register through the
 * same logic as PATCH /api/vehicle-availability (its status field permission
 * decides, 403 otherwise). damage:assess or damage:send.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'vehicle-status', { actions: ['damage:assess', 'damage:send'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = vehicleStatusSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await confirmVehicleStatus(await getPool(), id.data, parsed.data, user));
  });
}
