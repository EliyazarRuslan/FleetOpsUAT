import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormWithOwner } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { isIssuedPdfOf } from '@/server/vehicleVoucherForms/pdfUrl';
import { resolveServedBytes } from '@/server/sharepoint/serve';

/**
 * GET /api/mobile/voucher-forms/[id]/pdf — stream the caller's latest issued
 * voucher PDF (the final one once SIGNED; while DRAFT, the interim PDF of the
 * stages signed so far) with a real `application/pdf` content type.
 *
 * Exists because the raw `/uploads/…` static path is served by whatever sits
 * in front of the app (UAT's reverse proxy returns it as
 * `application/octet-stream`, which mobile Safari renders as garbage text).
 * Serving through the app pins the MIME type and keeps the mobile
 * ownership check on the document itself.
 *
 * When SharePoint-primary storage is enabled, bytes come from Graph via the
 * fc_sharepoint_files mapping; otherwise (or for legacy rows) disk fallback.
 */

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const id = parseVoucherId((await params).id);
    if (id === null) {
      return NextResponse.json({ success: false, error: 'Invalid voucher id' }, { status: 400 });
    }

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }
    const form = found.form;

    // Server-issued shape for this voucher only — anything else is rejected
    // before touching storage, so a tampered DB value can't traverse paths.
    const pdfUrl = form.pdfUrl;
    if (form.status === 'VOID' || !isIssuedPdfOf(form.id, pdfUrl)) {
      return NextResponse.json(
        { success: false, error: 'Voucher has no generated PDF' },
        { status: 404 },
      );
    }

    const resolved = await resolveServedBytes({ appUrl: pdfUrl });
    if (!resolved) {
      return NextResponse.json(
        { success: false, error: 'PDF file not found on this server' },
        { status: 404 },
      );
    }

    return new NextResponse(new Uint8Array(resolved.buffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${form.voucherNo}.pdf"`,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('[voucher-form pdf] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load voucher PDF' },
      { status: 500 },
    );
  }
}
