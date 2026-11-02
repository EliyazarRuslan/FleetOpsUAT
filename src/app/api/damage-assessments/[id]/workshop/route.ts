import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { workshopStartSchema } from '@/lib/damageBilling/assessmentSchemas';
import { requirePrincipalAction } from '@/server/accessControl';
import { damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';
import { startWorkshopJob } from '@/server/damageBilling/vehicleFollowUp';
import { WORKSHOP_WRITE_ROLES } from '../../../workshop/access';

/**
 * POST /api/damage-assessments/[id]/workshop { rowVersion, workshopName, vendorId? }
 * — open a BODY_WORK workshop job (same logic as POST /api/workshop; needs
 * workshop::check-in) and, with a vendor, release it to the vendor portal
 * for a quote (workshop::status-change, like PATCH /api/workshop/[id]/vendor).
 * An active job for the vehicle → 409 WORKSHOP_ACTIVE with its id.
 * damage:assess or damage:send.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'workshop', { actions: ['damage:assess', 'damage:send'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = workshopStartSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    await requirePrincipalAction(user, 'workshop', 'check-in', { legacyRoles: WORKSHOP_WRITE_ROLES });
    if (parsed.data.vendorId) {
      await requirePrincipalAction(user, 'workshop', 'status-change', { legacyRoles: WORKSHOP_WRITE_ROLES });
    }
    return ok(await startWorkshopJob(await getPool(), id.data, parsed.data, user), 201);
  });
}
