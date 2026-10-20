// PATCH /api/vendor/quotations/[qid] — the vendor's quote editor actions
// (spec §4, §15): save a draft, submit, amend or withdraw. Every action but
// `draft` needs an Idempotency-Key (UUID) header; line/total validation and
// pricing happen server-side in the lifecycle.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireJson, requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { idempotencyKeyOf, vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { limitVendorMutation } from '@/server/vendorPortal/mutationLimit';
import { amendQuote, saveDraft, submitQuote, withdrawQuote, type VendorActor } from '@/server/vendorPortal/lifecycle';

const paramsSchema = z.object({ qid: z.string().regex(/^[1-9]\d{0,9}$/u) });
const lines = z.array(z.unknown()).max(50);
const revision = z.number().int().min(0);
const bodySchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('draft'), lines, expectedRevision: revision }),
  z.strictObject({ action: z.enum(['submit', 'amend']), lines, expectedRevision: revision, notes: z.string().max(1000).optional() }),
  z.strictObject({ action: z.literal('withdraw'), expectedRevision: revision, reason: z.string().max(1000).optional() }),
]);
type Body = z.infer<typeof bodySchema>;

const fail = (error: string, status = 400) => vendorJson({ success: false, error }, { status });

function run(actor: VendorActor, qid: number, body: Body, idempotencyKey: string | null) {
  if (body.action === 'draft') return saveDraft(actor, qid, { lines: body.lines, expectedRevision: body.expectedRevision });
  const key = idempotencyKey as string;
  if (body.action === 'withdraw') {
    return withdrawQuote(actor, qid, { expectedRevision: body.expectedRevision, reason: body.reason, idempotencyKey: key });
  }
  const input = { lines: body.lines, expectedRevision: body.expectedRevision, notes: body.notes, idempotencyKey: key };
  return body.action === 'submit' ? submitQuote(actor, qid, input) : amendQuote(actor, qid, input);
}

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
    const idempotencyKey = idempotencyKeyOf(req.headers);
    if (body.data.action !== 'draft' && !idempotencyKey) return fail('Missing or invalid Idempotency-Key header');
    const limited = await limitVendorMutation(body.data.action === 'draft' ? 'draft' : 'decide', principal.vendorUserId);
    if (limited) return limited;
    const actor = {
      vendorId: principal.vendorId, vendorUserId: principal.vendorUserId,
      username: principal.username, displayName: principal.displayName,
    };
    const data = await run(actor, Number(p.data.qid), body.data, idempotencyKey);
    return vendorJson({ success: true, data });
  } catch (error) {
    return vendorErrorResponse(error, 'quotation patch');
  }
}
