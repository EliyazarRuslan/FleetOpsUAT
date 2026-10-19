// GET /api/workshop/quotations/[qid]/pdf?variant=VENDOR_COST|CUSTOMER|NO_PRICES
// Staff download of a vendor quotation PDF (spec §7, plan Task 4.5). Workshop
// view for all; the priced variants also need the markup permission. Lives
// under /api/workshop only — never reachable with a vendor session.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { requireModuleAction, requireModuleView } from '@/server/accessControl';
import { parseQuotationIdParam } from '@/server/vendorPortal/apiError';
import { vendorJson } from '@/server/vendorPortal/guard';
import { isQuotationPdfVariant } from '@/server/vendorPortal/pdf.layout';
import { loadQuotationDocument, QuotationDocumentError } from '@/server/vendorPortal/quotationDocument';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import { PRICING_LEGACY_ROLES, QUOTATION_VIEW_LEGACY_ROLES, SET_MARKUP_ACTION } from '../../reviewAccess';

const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

export async function GET(request: NextRequest, { params }: { params: Promise<{ qid: string }> }) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: QUOTATION_VIEW_LEGACY_ROLES });
    const quotationId = parseQuotationIdParam((await params).qid);
    if (quotationId == null) return fail('Invalid quotation ID', 400);
    const variant = request.nextUrl.searchParams.get('variant');
    if (!isQuotationPdfVariant(variant)) return fail('variant must be VENDOR_COST, CUSTOMER or NO_PRICES', 400);
    if (variant !== 'NO_PRICES') {
      await requireModuleAction(request, 'workshop', SET_MARKUP_ACTION, { legacyRoles: PRICING_LEGACY_ROLES });
    }
    if (!(await hasVendorPortalSchema(await getReadPool()))) return fail('Vendor portal database not set up', 503);

    const doc = await loadQuotationDocument(quotationId, variant);
    return new NextResponse(Buffer.from(doc.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${doc.filename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message, error.status);
    if (error instanceof QuotationDocumentError) return fail(error.message, error.status);
    console.error('[workshop quotation pdf GET]', error);
    return fail('Failed to generate the PDF', 500);
  }
}
