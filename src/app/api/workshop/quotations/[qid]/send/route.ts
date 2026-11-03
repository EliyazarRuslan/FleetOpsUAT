// POST /api/workshop/quotations/[qid]/send — email the CUSTOMER or NO_PRICES
// PDF to the customer (plan Task 4.6). Sensitive action, same-origin, JSON
// only, per-user rate limit; recipients are zod-validated emails only.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { getMailerStatus, MailAttachmentTooLarge } from '@/lib/mailer';
import { checkRateLimit } from '@/lib/rate-limit';
import { requireModuleAction } from '@/server/accessControl';
import { parseQuotationIdParam } from '@/server/vendorPortal/apiError';
import { sendCustomerQuotation } from '@/server/vendorPortal/customerEmail';
import { assertSameOrigin, requireJson, vendorJson } from '@/server/vendorPortal/guard';
import { QuotationDocumentError } from '@/server/vendorPortal/quotationDocument';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import { PRICING_LEGACY_ROLES, SEND_CUSTOMER_ACTION } from '../../reviewAccess';

const SEND_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

const email = z.email().max(254);
const bodySchema = z.strictObject({
  to: z.array(email).min(1).max(5),
  cc: z.array(email).max(5).optional(),
  message: z.string().max(2000).optional(),
  variant: z.enum(['CUSTOMER', 'NO_PRICES']),
});

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

async function readBody(request: NextRequest): Promise<z.infer<typeof bodySchema> | null> {
  try {
    const parsed = bodySchema.safeParse(await request.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ qid: string }> }) {
  try {
    const crossOrigin = assertSameOrigin(request);
    if (crossOrigin) return crossOrigin;
    const user = await requireModuleAction(request, 'workshop', SEND_CUSTOMER_ACTION, {
      legacyRoles: PRICING_LEGACY_ROLES,
    });
    const notJson = requireJson(request);
    if (notJson) return notJson;
    const quotationId = parseQuotationIdParam((await params).qid);
    if (quotationId == null) return fail('Invalid quotation ID', 400);
    const body = await readBody(request);
    if (!body) return fail('Give 1–5 valid recipient emails, up to 5 cc, a message under 2000 characters and a variant', 400);

    const limit = await checkRateLimit(`quotation-send:${user.userId}`, SEND_LIMIT);
    if (!limit.allowed) return fail('Too many quotation emails — try again later', 429);
    if (!getMailerStatus().enabled) return fail('Email is not set up', 503);
    if (!(await hasVendorPortalSchema(await getReadPool()))) return fail('Vendor portal database not set up', 503);

    const data = await sendCustomerQuotation(user, quotationId, body);
    return vendorJson({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    if (error instanceof QuotationDocumentError) return fail(error.message, error.status);
    if (error instanceof MailAttachmentTooLarge) return fail(error.message, 413);
    console.error('[workshop quotation send POST]', error);
    return fail('Failed to send the quotation', 500);
  }
}
