import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getReadPool } from '@/lib/db';
import { CHECK_STATUSES } from '@/lib/preopen/types';
import { ensurePreopenCheck } from '@/server/preopen/create';
import { fail, invalid, jsonBody, ok, preopenRoute } from '@/server/preopen/http';
import { listChecks, PREOPEN_TABS } from '@/server/preopen/list';

/**
 * GET  /api/pre-open?tab=prep|qc|all&status&q&page — the Prep / QC / All
 *      queues, badge counts and the "unlogged" safety net (SIGNED pre-open
 *      vouchers with no check row). Module view.
 * POST /api/pre-open { voucherId } — create the check from a signed pre-open
 *      voucher (the recovery path for a failed generate hook). Reuses
 *      ensurePreopenCheck, so it is idempotent: 201 when created, 200 when the
 *      check already exists; a voucher that is not a signed pre-open → 400
 *      NOT_APPLICABLE. preopen:manage-actions.
 */
const listQuerySchema = z.strictObject({
  tab: z.enum(PREOPEN_TABS).default('prep'),
  status: z.enum(CHECK_STATUSES).optional(),
  q: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

const createSchema = z.strictObject({
  voucherId: z.number().int().positive(),
});

export async function GET(request: NextRequest) {
  return preopenRoute(request, 'list', { actions: [] }, async () => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return invalid(parsed.error.issues);
    return ok(await listChecks(await getReadPool(), parsed.data));
  });
}

export async function POST(request: NextRequest) {
  return preopenRoute(request, 'create', { actions: ['preopen:manage-actions'], write: true }, async () => {
    const parsed = createSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    const result = await ensurePreopenCheck(parsed.data.voucherId);
    if (result.created) return ok({ created: true, checkId: result.checkId, ref: result.ref }, 201);
    switch (result.reason) {
      case 'EXISTS':
        return ok({ created: false, checkId: result.checkId });
      case 'NOT_APPLICABLE':
        return fail(400, 'That voucher is not a signed pre-open check', { code: 'NOT_APPLICABLE' });
      default:
        // OFF / NO_SCHEMA: the flag or schema changed after the route gate.
        return fail(404, 'Not found');
    }
  });
}
