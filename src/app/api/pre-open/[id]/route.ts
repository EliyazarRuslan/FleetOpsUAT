import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { getCheckDetail } from '@/server/preopen/detail';
import { fail, ok, preopenRoute } from '@/server/preopen/http';

/**
 * GET /api/pre-open/[id] — one check for the drawer: header (fresh rowVersion,
 *     read on the write pool), actions, event trail, Stage 1 answers and
 *     condition evidence (read-only), QC sign state and the suggested vehicle
 *     status. Module view. A non-UUID id is 404 before any read.
 */
type Params = { params: Promise<{ id: string }> };
const idSchema = z.uuid();

export async function GET(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'detail', { actions: [] }, async () => {
    const id = idSchema.safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    return ok(await getCheckDetail(await getPool(), id.data));
  });
}
