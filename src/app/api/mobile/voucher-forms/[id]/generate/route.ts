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
import { generateVoucherSchema, parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { putUpload } from '@/server/sharepoint/store';
import { getDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import { loadVoucherPdfConditions } from '@/server/vehicleCondition/pdfConditions';
import { SIGNATURE_MISMATCH_CODE, verifyingSignatureLoader } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { isPreopenTemplateId } from '@/lib/vehicleVouchers/catalog';
import { ensurePreopenCheck } from '@/server/preopen/create';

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
 *
 * Body (optional): `{ awaitSignatures: true }` — sent by a generate queued
 * offline behind its signs. A required signature still missing then answers
 * 409 SIGNATURE_PENDING (retryable: the queue backs off and tries again once
 * the signs have synced) instead of 400.
 *
 * Pre-open QC (plan Task 2.8): a SIGNED `pre-open-check` voucher also becomes
 * an fc_preopen_checks row on every path that answers with the document
 * (fresh, already-SIGNED replay, lost race). ensurePreopenCheck is idempotent
 * on the voucher id and never fails the response; the flag and the voucher
 * type are checked here first, so other vouchers and flag-off are untouched.
 */

/** Attachments that aren't pictures — the column also carries voucher PDFs. */
const NON_IMAGE = /\.pdf(?:$|\?)/i;

/** Creates the pre-open check for a signed pre-open voucher. Never rejects. */
const ensurePreopen = (form: { id: number; voucherType: string }): Promise<unknown> =>
  isPreopenTemplateId(form.voucherType) && preopenQcEnabled()
    ? ensurePreopenCheck(form.id).catch((e) => console.error('[preopen] ensurePreopenCheck failed', form.id, e))
    : Promise.resolve();

/**
 * The linked job's photos, for the voucher's contact sheet. Never throws: a
 * voucher that is ready to sign must not fail because the job's attachment list
 * couldn't be read — it prints without the photos instead.
 */
async function jobPhotosFor(jobId: string | null): Promise<string[]> {
  if (!jobId) return [];
  try {
    const urls = await getDetailingJobPhotoUrls(jobId);
    return urls.filter((url) => !NON_IMAGE.test(url));
  } catch (error) {
    console.error(`[voucher-form generate] job ${jobId} photos unavailable:`, error);
    return [];
  }
}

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

    const raw = await request.text().catch(() => '');
    let rawBody: unknown = {};
    try {
      rawBody = raw.trim() === '' ? {} : JSON.parse(raw);
    } catch {
      rawBody = null;
    }
    const body = generateVoucherSchema.safeParse(rawBody);
    if (!body.success) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }
    const form = found.form;

    if (form.status === 'SIGNED' && form.pdfUrl) {
      await ensurePreopen(form);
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
    const missing = template.sections.flatMap((section) =>
      section.signatures.filter((slot) => slot.required && !signedSlots.has(slot.key)),
    );
    if (missing.length > 0 && body.data.awaitSignatures) {
      return NextResponse.json(
        { success: false, error: 'Waiting for signatures to sync', code: 'SIGNATURE_PENDING' },
        { status: 409 },
      );
    }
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

    // Conditions are part of the signed record: a load failure fails the
    // generate (5xx → the offline queue retries) rather than printing without them.
    const [jobPhotoUrls, conditions] = await Promise.all([
      jobPhotosFor(form.jobId),
      loadVoucherPdfConditions(form.id, mobileUser.id),
    ]);
    // Signatures print only if their PNG still hashes to what was signed (M1).
    const verified = verifyingSignatureLoader(form.signatures, loadUploadBytes);
    const pdf = await renderVoucherPdf(form, template, verified.loader, jobPhotoUrls, conditions);
    const tampered = verified.mismatches();
    if (tampered.length > 0) {
      console.error(`[voucher-form generate] voucher ${form.id}: signature image changed after signing`, { slots: tampered });
      return NextResponse.json(
        {
          success: false,
          error: 'A signature image no longer matches what was signed. Ask the office to review this voucher.',
          code: SIGNATURE_MISMATCH_CODE,
          slots: tampered,
        },
        { status: 409 },
      );
    }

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
        await ensurePreopen(latest.form);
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
    await ensurePreopen(finalized);

    return NextResponse.json({ success: true, data: { pdfUrl, voucher: finalized } });
  } catch (error) {
    console.error('[voucher-form generate] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate voucher PDF' },
      { status: 500 },
    );
  }
}
