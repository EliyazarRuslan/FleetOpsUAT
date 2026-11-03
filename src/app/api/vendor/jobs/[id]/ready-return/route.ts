// POST /api/vendor/jobs/[id]/ready-return — the vendor marks the vehicle ready
// to collect (spec §4). Idempotency-Key header (UUID) required.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireJson, requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { idempotencyKeyOf, vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { markReadyToReturn } from '@/server/vendorPortal/readyReturn';
import { limitVendorMutation } from '@/server/vendorPortal/mutationLimit';

const paramsSchema = z.object({ id: z.string().trim().min(1).max(100) });
const bodySchema = z.strictObject({
  note: z.string().max(1000).optional(),
  estimatedReadyAt: z.string().max(10).nullable().optional(),
});

const fail = (error: string, status = 400) => vendorJson({ success: false, error }, { status });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  const notJson = requireJson(req);
  if (notJson) return notJson;
  const { principal } = guard;
  try {
    const p = paramsSchema.safeParse(await params);
    if (!p.success) return fail('Job not found', 404);
    const idempotencyKey = idempotencyKeyOf(req.headers);
    if (!idempotencyKey) return fail('Missing or invalid Idempotency-Key header');
    const body = bodySchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return fail('Invalid request');
    const limited = await limitVendorMutation('ready-return', principal.vendorUserId);
    if (limited) return limited;
    const data = await markReadyToReturn(
      { vendorId: principal.vendorId, vendorUserId: principal.vendorUserId, username: principal.username, displayName: principal.displayName },
      p.data.id,
      { idempotencyKey, note: body.data.note, estimatedReadyAt: body.data.estimatedReadyAt },
    );
    return vendorJson({ success: true, data });
  } catch (error) {
    return vendorErrorResponse(error, 'ready-return');
  }
}
