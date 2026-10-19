// GET /api/workshop/vendor-not-set — jobs waiting for the CCE to pick a vendor
// (plan Task 4.7). Empty until the vendor-portal schema exists.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleView } from '@/server/accessControl';
import { vendorJson } from '@/server/vendorPortal/guard';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import { listVendorNotSet } from '@/server/vendorPortal/vendorNotSet';
import { QUOTATION_VIEW_LEGACY_ROLES } from '../quotations/reviewAccess';

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: QUOTATION_VIEW_LEGACY_ROLES });
    if (!(await hasVendorPortalSchema(await getReadPool()))) return vendorJson({ success: true, data: [] });
    return vendorJson({ success: true, data: await listVendorNotSet() });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    console.error('[workshop vendor-not-set GET]', error);
    return fail('Failed to load jobs without a vendor', 500);
  }
}
