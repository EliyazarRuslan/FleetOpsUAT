import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import {
  finalizeVoucher,
  findTemplate,
  getVoucherFormWithOwner,
} from '@/server/vehicleVoucherForms/store';
import { renderVoucherPdf } from '@/server/vehicleVoucherForms/pdf';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { attachVoucherPdfToJob } from '@/server/vehicleVoucherForms/attach';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { putUpload } from '@/server/sharepoint/store';

/**
 * POST /api/mobile/voucher-forms/[id]/generate
 *
 * Renders the signed voucher to PDF, stores it alongside the other mobile
 * uploads (public/uploads/…, statically served — same shape as
 * /api/mobile/photos), flips the voucher to SIGNED and merges the PDF into the
 * detailing job's attachments.
 *
 * Idempotent: a voucher already SIGNED returns its existing pdfUrl, so an
 * offline replay of this call doesn't produce a second document.
 */

export async function POST(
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

    if (form.status === 'SIGNED' && form.pdfUrl) {
      return NextResponse.json({ success: true, data: { pdfUrl: form.pdfUrl, voucher: form } });
    }
    if (form.status !== 'DRAFT') {
      return NextResponse.json(
        { success: false, error: 'Voucher cannot be generated', code: 'VOUCHER_LOCKED' },
        { status: 409 },
      );
    }

    const template = findTemplate(form.voucherType);
    if (!template) {
      return NextResponse.json(
        { success: false, error: `Unknown voucher type: ${form.voucherType}` },
        { status: 400 },
      );
    }

    // Every required slot must carry a signature before the voucher becomes a
    // document — an unsigned voucher has no legal standing on paper either.
    const signedSlots = new Set(form.signatures.map((s) => s.slotKey));
    const missing = template.sections
      .flatMap((section) => section.signatures)
      .filter((slot) => slot.required && !signedSlots.has(slot.key));
    if (missing.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Missing signature: ${missing.map((s) => s.label).join(', ')}`,
          code: 'SIGNATURE_REQUIRED',
        },
        { status: 400 },
      );
    }

    const pdf = await renderVoucherPdf(form, template, loadUploadBytes);

    const filename = `${randomUUID()}.pdf`;
    const relativeKey = `voucher-forms/${form.id}/${filename}`;
    const stored = await putUpload({
      buffer: Buffer.from(pdf),
      mimeType: 'application/pdf',
      category: 'voucher-forms',
      vehicleNumber: form.vehicleNumber ?? null,
      extension: 'pdf',
      relativeKey,
    });
    const pdfUrl = stored.appUrl;

    const finalized = await finalizeVoucher(form.id, pdfUrl);
    if (!finalized) {
      // Lost the DRAFT race (a concurrent generate won) — report the winner's
      // document rather than leaving two PDFs around. SharePoint orphan is
      // acceptable; mapping still points at our file until cleaned manually.
      const latest = await getVoucherFormWithOwner(form.id);
      if (latest?.form.pdfUrl) {
        return NextResponse.json({
          success: true,
          data: { pdfUrl: latest.form.pdfUrl, voucher: latest.form },
        });
      }
      return NextResponse.json(
        { success: false, error: 'Voucher cannot be generated', code: 'VOUCHER_LOCKED' },
        { status: 409 },
      );
    }

    await attachVoucherPdfToJob(finalized);

    return NextResponse.json({ success: true, data: { pdfUrl, voucher: finalized } });
  } catch (error) {
    console.error('[voucher-form generate] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate voucher PDF' },
      { status: 500 },
    );
  }
}
