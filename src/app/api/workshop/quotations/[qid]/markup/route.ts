// PATCH /api/workshop/quotations/[qid]/markup — staff sets the customer markup
// (×1.3 / ×1.5) per vendor-quote line (spec §7, plan Task 4.2). Customer prices
// are computed server-side from the stored lines; the response is the staff
// pricing DTO (never served to vendors).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { isMarkupFactor, type MarkupFactor } from '@/lib/vendorPortal/markup';
import { MAX_LINES } from '@/lib/vendorPortal/totals';
import { requireModuleAction } from '@/server/accessControl';
import { assertSameOrigin, requireJson, vendorJson } from '@/server/vendorPortal/guard';
import { MarkupError, setQuotationMarkup } from '@/server/vendorPortal/markup';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import type { Role } from '@/types/auth';

const SET_MARKUP_ACTION = 'quotation:set-markup';
/** Legacy (pre-v2) allowlist: without it every logged-in staff role would pass. */
const SET_MARKUP_LEGACY_ROLES: Role[] = ['super_admin', 'cce', 'manager'];

const factorSchema = z.custom<MarkupFactor>(isMarkupFactor, 'Markup must be 1.3 or 1.5');

const bodySchema = z.strictObject({
  lines: z
    .array(z.strictObject({ itemId: z.number().int().positive(), factor: factorSchema }))
    .min(1)
    .max(MAX_LINES)
    .refine((ls) => new Set(ls.map((l) => l.itemId)).size === ls.length, 'Each line may appear once'),
});

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

function parseQid(qid: string): number | null {
  if (!/^\d{1,9}$/.test(qid)) return null;
  const n = Number(qid);
  return n > 0 ? n : null;
}

async function readBody(request: NextRequest): Promise<z.infer<typeof bodySchema> | null> {
  try {
    const parsed = bodySchema.safeParse(await request.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ qid: string }> }) {
  try {
    const crossOrigin = assertSameOrigin(request);
    if (crossOrigin) return crossOrigin;
    const user = await requireModuleAction(request, 'workshop', SET_MARKUP_ACTION, {
      legacyRoles: SET_MARKUP_LEGACY_ROLES,
    });
    const notJson = requireJson(request);
    if (notJson) return notJson;

    const quotationId = parseQid((await params).qid);
    if (quotationId == null) return fail('Invalid quotation ID', 400);
    const body = await readBody(request);
    if (!body) return fail('Each line needs an item and a markup of ×1.3 or ×1.5', 400);
    if (!(await hasVendorPortalSchema(await getReadPool()))) return fail('Vendor portal database not set up', 503);

    const data = await setQuotationMarkup(user, quotationId, body.lines);
    return vendorJson({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    if (error instanceof MarkupError) return fail(error.message, error.status);
    console.error('[workshop quotation markup PATCH]', error);
    return fail('Failed to set markup', 500);
  }
}
