import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { qcOutcomeSchema } from '@/lib/preopen/actionSchemas';
import { actorOf, fail, invalid, jsonBody, ok, preopenRoute } from '@/server/preopen/http';
import { failQc, signQc } from '@/server/preopen/qc';

/**
 * POST /api/pre-open/[id]/qc
 *   { rowVersion, outcome: 'PASS' }
 *     — sign the check off as Ready for Delivery: typed signature (the
 *       caller's name), QC Log Summary PDF stored in the private `preopen-qc`
 *       bucket, status QC_PASSED.
 *   { rowVersion, outcome: 'FAIL', note (10–1000), actions: [{ category, label }] (1–20) }
 *     — QC_FAILED with the note; the QC actions go back to prep.
 * 200 with the fresh check detail. preopen:qc-sign (sensitive: deny unless
 * granted). A stale rowVersion → 409 CONFLICT; not signable → 409 BAD_STATUS;
 * an action verified by its own doer → 409 SELF_VERIFY (owner decision Q5).
 */
type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'qc', { actions: ['preopen:qc-sign'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = qcOutcomeSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    const pool = await getPool();
    const body = parsed.data;
    const view = body.outcome === 'PASS'
      ? await signQc(pool, id.data, body, actorOf(user))
      : await failQc(pool, id.data, body, actorOf(user));
    return ok(view);
  });
}
