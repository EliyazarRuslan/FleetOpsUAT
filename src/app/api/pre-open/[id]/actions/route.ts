import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { addActionSchema } from '@/lib/preopen/actionSchemas';
import { addManualAction } from '@/server/preopen/actions';
import { actorOf, fail, invalid, jsonBody, ok, preopenRoute } from '@/server/preopen/http';

/**
 * POST /api/pre-open/[id]/actions { rowVersion, category, label } — add a
 * manual prep action (source MANUAL, status OPEN). 201 with the fresh detail
 * view (new rowVersion); a stale rowVersion → 409 CONFLICT.
 * preopen:manage-actions.
 */
type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'add-action', { actions: ['preopen:manage-actions'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = addActionSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await addManualAction(await getPool(), id.data, parsed.data, actorOf(user)), 201);
  });
}
