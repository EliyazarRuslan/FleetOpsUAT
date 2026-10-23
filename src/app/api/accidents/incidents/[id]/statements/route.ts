import type { NextRequest } from 'next/server';
import { z } from 'zod';
import type { ReportCreateInput } from '@/lib/accidents/schemas';
import { createDraft } from '@/server/accidents/reports';
import { pinPlate } from '@/server/accidents/mobile/routeParts';
import { incidentHeader } from '@/server/accidents/web/caseDetail';
import { assertServerId, fail, jsonBody, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';

/**
 * POST /api/accidents/incidents/[id]/statements — start an office statement on
 * this incident case: { form? } (lenient draft sections, same zod schema as
 * mobile). The plate is the case's. Needs accidents:report-create; 30 / hour.
 */
const CREATE_LIMIT = { max: 30, windowMs: 60 * 60 * 1000 };
const bodySchema = z.object({ form: z.record(z.string(), z.unknown()).optional() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return staffAccidentRoute(request, 'statement-create', 'report-create', async (user) => {
    const { id } = await params;
    assertServerId(id);
    const parsed = bodySchema.safeParse((await jsonBody(request)) ?? {});
    if (!parsed.success) return fail(400, 'Invalid statement', { code: 'INVALID' });
    const limited = await staffRateLimited('statement-create', user.userId, CREATE_LIMIT);
    if (limited) return limited;
    const { vehicleNo } = await incidentHeader(id);
    const form = pinPlate(parsed.data.form as ReportCreateInput['form'], vehicleNo);
    const draft = await createDraft({ caseId: id, form }, staffActor(user), { origin: { kind: 'STANDALONE' } });
    return ok(draft, 201);
  });
}
