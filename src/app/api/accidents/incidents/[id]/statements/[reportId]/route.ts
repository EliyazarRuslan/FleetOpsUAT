import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { ReportUpdateInput } from '@/lib/accidents/schemas';
import { updateDraft } from '@/server/accidents/reports';
import { listReportAttachments } from '@/server/accidents/reportFiles';
import { pinPlate } from '@/server/accidents/mobile/routeParts';
import { toStaffStatement } from '@/server/accidents/web/detail';
import { fail, jsonBody, ok, staffAccidentRoute, staffRateLimited } from '@/server/accidents/web/http';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * GET   /api/accidents/incidents/[id]/statements/[reportId] — the statement, NRICs masked.
 * PATCH — office autosave: { form (lenient, whole sections), expectedRevision? }.
 *         No event (it fires every 800 ms); a stale revision is 409 CONFLICT, a
 *         signed / void statement 409 NOT_DRAFT. An NRIC left out keeps the stored one.
 *         Needs accidents:report-create.
 */
type Params = { params: Promise<{ id: string; reportId: string }> };

const AUTOSAVE_LIMIT = { max: 600, windowMs: 15 * 60 * 1000 };
const patchSchema = z.object({
  form: z.record(z.string(), z.unknown()),
  expectedRevision: z.number().int().min(1).optional(),
});

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement', null, async () => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    return ok(toStaffStatement(view, header, await listReportAttachments(view.id)));
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-autosave', 'report-create', async (user) => {
    const parsed = patchSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Invalid statement', { code: 'INVALID' });
    const limited = await staffRateLimited('autosave', user.userId, AUTOSAVE_LIMIT);
    if (limited) return limited;
    const { id, reportId } = await params;
    const { header } = await loadCaseStatement(id, reportId);
    const { form, expectedRevision } = parsed.data;
    const out = await updateDraft(reportId, {
      form: pinPlate(form as ReportUpdateInput['form'], header.vehicleNo),
      ...(expectedRevision ? { expectedRevision } : {}),
    });
    return ok({ id: reportId, revision: out.revision });
  });
}
