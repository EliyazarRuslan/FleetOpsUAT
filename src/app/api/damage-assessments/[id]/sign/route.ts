import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { versionOnlySchema } from '@/lib/damageBilling/assessmentSchemas';
import { actorOf, damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';
import { signAssessment } from '@/server/damageBilling/settle';

/**
 * POST /api/damage-assessments/[id]/sign { rowVersion } — the CCE signs a
 * READY, fully priced settlement: the statement PDF is rendered from the
 * stored lines into the private bucket and signed_by / signed_at stamped
 * (typed signature — the signed-in user's name). Status stays READY. damage:send.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'sign', { actions: ['damage:send'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = versionOnlySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await signAssessment(await getPool(), id.data, parsed.data.rowVersion, actorOf(user)));
  });
}
