// GET /api/workshop/quotations/[qid]/context — approver context card (spec §16,
// plan Task 4.3). Staff-only: carries markup, customer prices and margin.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleAction, requireModuleView } from '@/server/accessControl';
import { getApproverContext } from '@/server/vendorPortal/approverContext';
import { vendorJson } from '@/server/vendorPortal/guard';
import { parseQuotationIdParam } from '@/server/vendorPortal/apiError';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import { PRICING_LEGACY_ROLES, QUOTATION_VIEW_LEGACY_ROLES, SET_MARKUP_ACTION } from '../../reviewAccess';

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

/** Same check as the markup route; a 403 just means "no customer pricing". */
async function canSetMarkup(request: NextRequest): Promise<boolean> {
  try {
    await requireModuleAction(request, 'workshop', SET_MARKUP_ACTION, { legacyRoles: PRICING_LEGACY_ROLES });
    return true;
  } catch (error) {
    if (error instanceof AuthError && error.status === 403) return false;
    throw error;
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ qid: string }> }) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: QUOTATION_VIEW_LEGACY_ROLES });
    const quotationId = parseQuotationIdParam((await params).qid);
    if (quotationId == null) return fail('Invalid quotation ID', 400);
    if (!(await hasVendorPortalSchema(await getReadPool()))) return fail('Vendor portal database not set up', 503);

    const data = await getApproverContext(quotationId, { canSetMarkup: await canSetMarkup(request) });
    if (!data) return fail('Quotation not found', 404);
    return vendorJson({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    console.error('[workshop quotation context GET]', error);
    return fail('Failed to load quotation context', 500);
  }
}
