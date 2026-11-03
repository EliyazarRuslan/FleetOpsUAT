// POST /api/vendor/uploads — one vendor file (quote PDF or photo), multipart
// field `file` + optional `quotationId` (spec §15 "Malicious uploads"). The
// only multipart vendor route: Origin is still checked (requireVendor), the
// JSON content-type rule is not. Rate limited per vendor user. Content-Length
// is required (411) and capped (413); the body is then read through a
// byte-counting stream that aborts past the cap (a lying length cannot make us
// buffer more) and parsed as multipart from those bytes; the file's real size
// is checked again; type by magic bytes.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { checkRateLimit } from '@/lib/rate-limit';
import { requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { MAX_UPLOAD_BYTES, storeVendorUpload } from '@/server/vendorPortal/uploads';
import { readBodyCapped } from '@/server/vendorPortal/cappedBody';

/** Multipart framing on top of the file itself. */
const FORM_OVERHEAD_BYTES = 64 * 1024;
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + FORM_OVERHEAD_BYTES;
const UPLOADS_PER_WINDOW = 60;
const quotationIdSchema = z.string().regex(/^[1-9]\d{0,9}$/u).transform(Number);

const fail = (error: string, status = 400) => vendorJson({ success: false, error }, { status });
const tooLarge = () => fail('File too large — maximum 15 MB', 413);

export async function POST(req: NextRequest) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  const { principal } = guard;
  try {
    const type = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (type !== 'multipart/form-data') return fail('Unsupported media type', 415);
    const lengthHeader = req.headers.get('content-length')?.trim() ?? '';
    if (!/^\d{1,15}$/u.test(lengthHeader)) return fail('Length required', 411);
    if (Number(lengthHeader) > MAX_BODY_BYTES) return tooLarge();

    const rl = await checkRateLimit(`vendor-upload:${principal.vendorUserId}`, { max: UPLOADS_PER_WINDOW });
    if (!rl.allowed) {
      return vendorJson(
        { success: false, error: 'Too many uploads — please wait a few minutes' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.resetIn / 1000)) } },
      );
    }

    const body = await readBodyCapped(req.body, MAX_BODY_BYTES);
    if (!body) return tooLarge();
    const form = await new Response(body, { headers: { 'content-type': req.headers.get('content-type') ?? '' } })
      .formData()
      .catch(() => null);
    const file = form?.get('file');
    if (!form || !(file instanceof File)) return fail('Attach one file');
    if (form.getAll('file').length !== 1) return fail('Attach one file');
    if (file.size > MAX_UPLOAD_BYTES) return tooLarge();
    const rawQid = form.get('quotationId');
    let quotationId: number | null = null;
    if (rawQid != null && rawQid !== '') {
      const q = quotationIdSchema.safeParse(rawQid);
      if (!q.success) return fail('Quote not found', 404);
      quotationId = q.data;
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > MAX_UPLOAD_BYTES) return tooLarge();
    const data = await storeVendorUpload(
      { vendorId: principal.vendorId, vendorUserId: principal.vendorUserId, username: principal.username, displayName: principal.displayName },
      { buffer, declaredType: file.type, quotationId },
    );
    return vendorJson({ success: true, data }, { status: 201 });
  } catch (error) {
    return vendorErrorResponse(error, 'upload');
  }
}
