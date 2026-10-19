// GET /api/workshop/quotations/[qid]/context — approver context card (spec §16,
// plan Task 4.3). Staff-only: carries markup, customer prices and margin.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleView } from '@/server/accessControl';
import { getApproverContext } from '@/server/vendorPortal/approverContext';
import { vendorJson } from '@/server/vendorPortal/guard';
import { parseQuotationIdParam } from '@/server/vendorPortal/apiError';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import type { Role } from '@/types/auth';
import { WORKSHOP_WRITE_ROLES } from '../../../access';

/** Legacy (pre-v2) audience: the Workshop data API's own allowlist, plus the
 *  manager who decides quotes over the threshold (GB_QUOTA_MGR). */
const CONTEXT_LEGACY_ROLES: Role[] = [...WORKSHOP_WRITE_ROLES, 'manager'];

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

export async function GET(request: NextRequest, { params }: { params: Promise<{ qid: string }> }) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: CONTEXT_LEGACY_ROLES });
    const quotationId = parseQuotationIdParam((await params).qid);
    if (quotationId == null) return fail('Invalid quotation ID', 400);
    if (!(await hasVendorPortalSchema(await getReadPool()))) return fail('Vendor portal database not set up', 503);

    const data = await getApproverContext(quotationId);
    if (!data) return fail('Quotation not found', 404);
    return vendorJson({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    console.error('[workshop quotation context GET]', error);
    return fail('Failed to load quotation context', 500);
  }
}
