import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { versionOnlySchema } from '@/lib/damageBilling/assessmentSchemas';
import { reopenAssessment } from '@/server/damageBilling/assessments';
import { actorOf, damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';

/**
 * POST /api/damage-assessments/[id]/reopen { rowVersion } — CCE reopens a
 * NO_CHARGE assessment as DRAFT (to add a manual line or a mileage
 * allowance). Audited. damage:assess.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'reopen', { actions: ['damage:assess'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = versionOnlySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await reopenAssessment(await getPool(), id.data, parsed.data.rowVersion, actorOf(user)));
  });
}
