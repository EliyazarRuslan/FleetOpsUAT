import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { workshopSendSchema } from '@/lib/preopen/actionSchemas';
import { requirePrincipalAction } from '@/server/accessControl';
import { fail, invalid, jsonBody, ok, preopenRoute } from '@/server/preopen/http';
import { sendToWorkshop } from '@/server/preopen/workshop';
import { WORKSHOP_WRITE_ROLES } from '../../../workshop/access';

/**
 * POST /api/pre-open/[id]/workshop { rowVersion, actionIds (1–20), workshopName, vendorId?, linkJobId? }
 * — open a workshop job for the picked prep actions (BODY_WORK when all are
 * bodywork, else GENERAL_REPAIR; same logic as POST /api/workshop, so it needs
 * workshop::check-in) and, with a vendor, release it to the vendor portal for
 * a quote (workshop::status-change, like PATCH /api/workshop/[id]/vendor).
 * An active job for the vehicle → 409 WORKSHOP_ACTIVE with its id (plus the
 * check's fresh `rowVersion` when a job was opened after the claim); resending
 * with `linkJobId` = that id only stamps the actions (no new job).
 * 201 { check, workshopJobId, vendor }. preopen:workshop.
 */
type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'workshop', { actions: ['preopen:workshop'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = workshopSendSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    await requirePrincipalAction(user, 'workshop', 'check-in', { legacyRoles: WORKSHOP_WRITE_ROLES });
    if (parsed.data.vendorId) {
      await requirePrincipalAction(user, 'workshop', 'status-change', { legacyRoles: WORKSHOP_WRITE_ROLES });
    }
    return ok(await sendToWorkshop(await getPool(), id.data, parsed.data, user), 201);
  });
}
