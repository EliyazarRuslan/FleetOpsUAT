import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { ReportUpdateInput } from '@/lib/accidents/schemas';
import { updateDraft } from '@/server/accidents/reports';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { loadStatementDto } from '@/server/accidents/mobile/statementDto';
import { fail, jsonBody, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { pinPlate } from '@/server/accidents/mobile/routeParts';

/**
 * GET   /api/mobile/accidents/[ref] — the statement, NRICs masked (ref = id or cr-<clientReportId>).
 * PATCH /api/mobile/accidents/[ref] — autosave: { form (lenient, whole sections), expectedRevision?, gps? }.
 *
 * Autosave writes no event (it fires every 800 ms). `clientSeq` is the phone's
 * edit stamp: a draft no newer than the newest applied one (an offline copy
 * replayed after a live save) answers 200 `{ ignored: true }` without writing.
 * A stale expectedRevision is 409 CONFLICT; a signed / void statement is 409 NOT_DRAFT. An NRIC left
 * out of a section keeps the stored one (clients only hold masks).
 */
type Params = { params: Promise<{ ref: string }> };

const AUTOSAVE_LIMIT = { max: 600, windowMs: 15 * 60 * 1000 };

const patchSchema = z.object({
  form: z.record(z.string(), z.unknown()),
  expectedRevision: z.number().int().min(1).optional(),
  gps: z.unknown().optional(),
  clientSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
});

export async function GET(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'get', async (user) => {
    const view = await loadMobileReport((await params).ref, user);
    return ok(await loadStatementDto(view, user.id));
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'autosave', async (user) => {
    const parsed = patchSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Invalid statement', { code: 'INVALID' });
    const limited = await rateLimited('autosave', user.id, AUTOSAVE_LIMIT);
    if (limited) return limited;
    const view = await loadMobileReport((await params).ref, user);
    const header = await caseHeader(view.caseId);
    const { form, expectedRevision, gps, clientSeq } = parsed.data;
    const out = await updateDraft(view.id, {
      form: pinPlate(form as ReportUpdateInput['form'], header.vehicleNo),
      ...(expectedRevision ? { expectedRevision } : {}),
      ...(gps ? { gps: gps as ReportUpdateInput['gps'] } : {}),
      ...(clientSeq !== undefined ? { clientSeq } : {}),
    });
    return ok({ id: view.id, revision: out.revision, ...(out.ignored ? { ignored: true } : {}) });
  }, 'report-create');
}
