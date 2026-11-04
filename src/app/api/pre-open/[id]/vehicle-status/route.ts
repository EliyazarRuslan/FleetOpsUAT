import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { vehicleStatusSchema } from '@/lib/preopen/vehicleStatus';
import { fail, invalid, jsonBody, ok, preopenRoute } from '@/server/preopen/http';
import { confirmPreopenVehicleStatus } from '@/server/preopen/vehicleStatus';

/**
 * POST /api/pre-open/[id]/vehicle-status { rowVersion, status: 'Pending QC' | 'Available' }
 * — confirm the availability-register suggestion for the check's plate through
 * the same logic as PATCH /api/vehicle-availability (its `status` field
 * permission included; never changeVehicleStatus). A plate missing from the
 * register → 409 NOT_ON_REGISTER. 200 with the fresh check detail (like the
 * action routes). preopen:manage-actions.
 */
type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'vehicle-status', { actions: ['preopen:manage-actions'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = vehicleStatusSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await confirmPreopenVehicleStatus(await getPool(), id.data, parsed.data, user));
  });
}
