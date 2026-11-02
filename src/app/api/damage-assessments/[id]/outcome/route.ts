import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { outcomeSchema } from '@/lib/damageBilling/assessmentSchemas';
import { actorOf, damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';
import { recordOutcome } from '@/server/damageBilling/settle';

/**
 * POST /api/damage-assessments/[id]/outcome { rowVersion, outcome, note } —
 * the customer's answer, recorded by the CCE (spec A1): SENT → ACCEPTED,
 * DISPUTED (note) or WAIVED (note). WAIVED waives the linked charge while it
 * is DRAFT / SENT / DISPUTED; DISPUTED disputes it only when SENT. damage:outcome.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'outcome', { actions: ['damage:outcome'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = outcomeSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await recordOutcome(await getPool(), id.data, parsed.data, actorOf(user)));
  });
}
