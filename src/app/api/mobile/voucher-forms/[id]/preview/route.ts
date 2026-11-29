import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormForCaller, voucherCallerOf } from '@/server/vehicleVoucherForms/access';
import { checkRateLimit } from '@/lib/rate-limit';
import { loadVoucherPdfConditions } from '@/server/vehicleCondition/pdfConditions';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import { formRetiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { jobDashboardPhotosFor, jobPhotosFor, SIGNATURE_MISMATCH_MESSAGE } from '@/server/vehicleVoucherForms/issue';
import { mergeVoucherPhotos } from '@/server/vehicleVoucherForms/jobPhotos';
import { jobLocationFor } from '@/server/vehicleVoucherForms/jobLocation';
import { DRAFT_WATERMARK, renderVoucherPdf } from '@/server/vehicleVoucherForms/pdf';
import { SIGNATURE_MISMATCH_CODE, verifyingSignatureLoader } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';

/**
 * GET /api/mobile/voucher-forms/[id]/preview — a read-only, watermarked draft
 * PDF the CCR can show the customer before they sign. Every stage prints (so
 * the customer reads Close before signing it) under the DRAFT watermark.
 *
 * Never stored, never attached to the job, never sendable: the bytes go
 * straight back in the response. Someone else's voucher is 404; a SIGNED / VOID
 * voucher already has a real PDF (409 VOUCHER_LOCKED); an old-form voucher is
 * 409 FORM_RETIRED; a signed stage whose signature image no longer matches is
 * refused as in the issue path; 30 previews per mobile user per hour (429).
 */
const PREVIEW_LIMIT = { max: 30, windowMs: 60 * 60 * 1000 };

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...extra }, { status });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return fail('Unauthorized', 401);

    const id = parseVoucherId((await params).id);
    if (id === null) return fail('Invalid voucher id', 400);

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) return fail('Voucher not found', 404);
    const form = found.form;

    if (form.status !== 'DRAFT') {
      return fail('Voucher cannot be previewed', 409, { code: 'VOUCHER_LOCKED' });
    }
    const template = voucherTemplateOf(findTemplate(form.voucherType), form);
    if (!template) return formRetiredResponse();

    const limit = await checkRateLimit(`voucher-preview:${mobileUser.id}`, PREVIEW_LIMIT);
    if (!limit.allowed) return fail('Too many previews — try again later', 429);

    const [jobPhotos, dashboardPhotos, conditions, jobLocation] = await Promise.all([
      jobPhotosFor(form.jobId),
      jobDashboardPhotosFor(form.jobId),
      loadVoucherPdfConditions(form.id, voucherCallerOf(mobileUser)),
      jobLocationFor(form.jobId),
    ]);
    const verified = verifyingSignatureLoader(form.signatures, loadUploadBytes);
    const pdf = await renderVoucherPdf(form, template, verified.loader, [], { ...conditions, jobLocation }, {
      watermark: DRAFT_WATERMARK,
      labelledPhotos: mergeVoucherPhotos(dashboardPhotos, jobPhotos),
    });
    const tampered = verified.mismatches();
    if (tampered.length > 0) {
      console.error(`[voucher-form preview] voucher ${form.id}: signature image changed after signing`, { slots: tampered });
      return fail(SIGNATURE_MISMATCH_MESSAGE, 409, { code: SIGNATURE_MISMATCH_CODE, slots: tampered });
    }

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${form.voucherNo}-draft.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[voucher-form preview] failed:', error);
    return fail('Failed to build the preview', 500);
  }
}
