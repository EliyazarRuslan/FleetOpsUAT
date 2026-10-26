import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { saveAssessmentSchema } from '@/lib/damageBilling/assessmentSchemas';
import { getAssessment, saveAssessment } from '@/server/damageBilling/assessments';
import { actorOf, damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';

/**
 * GET   /api/damage-assessments/[id] — header, stored lines, a fresh engine
 *       recompute (lineKeys for editing), evidence photos, canSign.
 * PATCH /api/damage-assessments/[id] — save the CCE's full choice set with the
 *       rowVersion it saw (mismatch → 409 CONFLICT). The server recomputes the
 *       engine; lowering / raising / removing needs a reason; a raise above the
 *       engine price → PENDING_MANAGER. damage:assess.
 */
type Params = { params: Promise<{ id: string }> };
const idSchema = z.uuid();

export async function GET(request: NextRequest, { params }: Params) {
  return damageRoute(request, 'detail', { actions: ['damage:assess', 'damage:approve-raise'] }, async () => {
    const id = idSchema.safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    return ok(await getAssessment(await getPool(), id.data));
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return damageRoute(request, 'save', { actions: ['damage:assess'], write: true }, async (user) => {
    const id = idSchema.safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = saveAssessmentSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await saveAssessment(await getPool(), id.data, parsed.data, actorOf(user)));
  });
}
