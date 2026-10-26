import type { NextRequest } from 'next/server';
import { getPool, getReadPool } from '@/lib/db';
import { listQuerySchema, openAssessmentSchema } from '@/lib/damageBilling/assessmentSchemas';
import { listToAssess } from '@/server/damageBilling/assessmentList';
import { openAssessment } from '@/server/damageBilling/assessments';
import { actorOf, damageRoute, invalid, jsonBody, ok } from '@/server/damageBilling/http';

/**
 * GET  /api/damage-assessments?filter=to-assess|needs-manager|open|all&page —
 *      the "To assess" tab: locked close-rental check-ins with something
 *      billable and no assessment, plus assessments by status, newest first,
 *      with badge counts. damage:assess or damage:approve-raise (managers).
 * POST /api/damage-assessments { conditionId } — open (idempotent: an
 *      existing assessment is returned, 200; a new one is 201). Nothing
 *      billable → NO_CHARGE. damage:assess.
 */
export async function GET(request: NextRequest) {
  return damageRoute(request, 'list', { actions: ['damage:assess', 'damage:approve-raise'] }, async () => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await listToAssess(await getReadPool(), parsed.data));
  });
}

export async function POST(request: NextRequest) {
  return damageRoute(request, 'open', { actions: ['damage:assess'], write: true }, async (user) => {
    const parsed = openAssessmentSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    const { created, assessment } = await openAssessment(await getPool(), parsed.data.conditionId, actorOf(user));
    return ok(assessment, created ? 201 : 200);
  });
}
