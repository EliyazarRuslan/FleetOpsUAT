import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { canPerformAction } from '@/server/accessControl';
import type { ReportCreateInput } from '@/lib/accidents/schemas';
import { createDraft } from '@/server/accidents/reports';
import { clientRef } from '@/server/accidents/mobile/access';
import { fail, jsonBody, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { createOriginSchema, resolveCreateOrigin } from '@/server/accidents/mobile/origin';
import { listMyStatements } from '@/server/accidents/mobile/reads';
import { actorOf, clientIdSchema, pinPlate } from '@/server/accidents/mobile/routeParts';

/**
 * GET  /api/mobile/accidents — the caller's statements (newest first).
 * POST /api/mobile/accidents — start a statement (spec 2026-10-23 §4).
 *
 * Body: { clientReportId (uuid), origin: {jobId} | {recoveryId} | {vehicleNo}, form?, gps? }.
 * The plate comes from the origin record; the statement attaches to (or opens)
 * that plate's incident case. Replaying the same clientReportId returns the
 * same statement (200) — the offline queue relies on it. 403 without
 * accidents:report-create; 20 creates per hour.
 */
const CREATE_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

const bodySchema = z.object({
  clientReportId: clientIdSchema,
  origin: createOriginSchema,
  form: z.record(z.string(), z.unknown()).optional(),
  gps: z.unknown().optional(),
});

export async function GET(request: NextRequest) {
  return mobileAccidentRoute(request, 'list', async (user) => ok(await listMyStatements(user.id)));
}

export async function POST(request: NextRequest) {
  return mobileAccidentRoute(request, 'create', async (user) => {
    const parsed = bodySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Pick the job, the recovery or the vehicle', { code: 'INVALID' });
    if (!(await canPerformAction(user.role, 'accidents', 'report-create'))) return fail(403, 'You cannot start accident statements');
    const limited = await rateLimited('create', user.id, CREATE_LIMIT);
    if (limited) return limited;

    const { clientReportId, origin, form, gps } = parsed.data;
    const resolved = await resolveCreateOrigin(origin, user);
    const draft = await createDraft(
      {
        vehicleNo: resolved.vehicleNo, clientReportId,
        form: pinPlate(form as ReportCreateInput['form'], resolved.vehicleNo), gps: gps as ReportCreateInput['gps'],
      },
      actorOf(user),
      { origin: resolved.origin },
    );
    return ok({ ...draft, ref: clientRef(clientReportId) }, draft.created ? 201 : 200);
  });
}
