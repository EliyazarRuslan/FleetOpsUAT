import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { sendBackSchema } from '@/lib/damageBilling/assessmentSchemas';
import { sendBack } from '@/server/damageBilling/assessments';
import { actorOf, damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';

/**
 * POST /api/damage-assessments/[id]/send-back { rowVersion, note } — manager
 * returns the assessment to the CCE: PENDING_MANAGER → DRAFT. damage:approve-raise.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'send-back', { actions: ['damage:approve-raise'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = sendBackSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await sendBack(await getPool(), id.data, parsed.data.rowVersion, parsed.data.note, actorOf(user)));
  });
}
