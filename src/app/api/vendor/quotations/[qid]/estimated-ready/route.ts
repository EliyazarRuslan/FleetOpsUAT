// PATCH /api/vendor/quotations/[qid]/estimated-ready — the vendor's estimated
// ready date on an approved quote (today..+90 days SGT, or null to clear).
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireJson, requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { setEstimatedReadyAt } from '@/server/vendorPortal/readyReturn';
import { limitVendorMutation } from '@/server/vendorPortal/mutationLimit';

const paramsSchema = z.object({ qid: z.string().regex(/^[1-9]\d{0,9}$/u) });
const bodySchema = z.strictObject({
  estimatedReadyAt: z.string().max(10).nullable(),
  expectedRevision: z.number().int().min(0),
});

const fail = (error: string, status = 400) => vendorJson({ success: false, error }, { status });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ qid: string }> }) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  const notJson = requireJson(req);
  if (notJson) return notJson;
  const { principal } = guard;
  try {
    const p = paramsSchema.safeParse(await params);
    if (!p.success) return fail('Quote not found', 404);
    const body = bodySchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return fail('Invalid request');
    const limited = await limitVendorMutation('estimated-ready', principal.vendorUserId);
    if (limited) return limited;
    const data = await setEstimatedReadyAt(
      { vendorId: principal.vendorId, vendorUserId: principal.vendorUserId, username: principal.username, displayName: principal.displayName },
      Number(p.data.qid),
      body.data,
    );
    return vendorJson({ success: true, data });
  } catch (error) {
    return vendorErrorResponse(error, 'estimated-ready');
  }
}
