import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormForCaller } from '@/server/vehicleVoucherForms/access';
import { getMailerStatus, MAX_ATTACHMENT_BYTES, MailAttachmentTooLarge } from '@/lib/mailer';
import { checkRateLimit } from '@/lib/rate-limit';
import { resolveServedBytes } from '@/server/sharepoint/serve';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import { formRetiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { sendVoucherCopy } from '@/server/vehicleVoucherForms/sendCopy';
import { isIssuedPdfOf, PDF_OUT_OF_DATE } from '@/server/vehicleVoucherForms/pdfUrl';
import { draftPdfIsStale } from '@/server/vehicleVoucherForms/issue';

/**
 * POST /api/mobile/voucher-forms/[id]/send — email the customer a copy of the
 * caller's latest issued voucher PDF (spec 2026-10-21 §6.9): the final one once
 * SIGNED, or while DRAFT the interim PDF of the stages signed so far (worded as
 * in progress — see composeVoucherEmail).
 *
 * Body: { to: email[1..3], note?: ≤500 chars }. Someone else's voucher is 404;
 * no issued PDF (no stage signed yet) or VOID is 409 NOT_SIGNED; a draft whose
 * PDF predates its latest signature is 409 PDF_OUT_OF_DATE; 10 sends per mobile user per hour (429); mailer
 * not configured is 503; a PDF over the 10 MB attachment cap is 413. Records
 * customer_email / sent_at / sent_to and audits VOUCHER_SENT (recipients only).
 * A voucher saved on a removed form is 409 FORM_RETIRED (its PDF still opens).
 */
const SEND_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 };

const bodySchema = z.strictObject({
  to: z.array(z.email().max(254)).min(1).max(3),
  note: z.string().max(500).optional(),
});

const fail = (error: string, status: number, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return fail('Unauthorized', 401);

    const id = parseVoucherId((await params).id);
    if (id === null) return fail('Invalid voucher id', 400);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail('Give 1–3 valid email addresses and a note under 500 characters', 400);
    const to = [...new Set(parsed.data.to.map((e) => e.trim().toLowerCase()))];

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) return fail('Voucher not found', 404);
    const form = found.form;
    const pdfUrl = form.pdfUrl;
    if (form.status === 'VOID' || !isIssuedPdfOf(form.id, pdfUrl)) {
      return fail('Sign a stage first', 409, 'NOT_SIGNED');
    }
    // A draft's PDF must be the one issued for the signatures and job photos
    // it holds now — else the email would describe stages the attachment
    // shows as pending, or leave out photos taken since.
    if (await draftPdfIsStale(form)) return fail(PDF_OUT_OF_DATE.message, 409, PDF_OUT_OF_DATE.code);
    const template = voucherTemplateOf(findTemplate(form.voucherType), form);
    if (!template) return formRetiredResponse();

    const limit = await checkRateLimit(`voucher-send:${mobileUser.id}`, SEND_LIMIT);
    if (!limit.allowed) return fail('Too many emails sent — try again later', 429);
    if (!getMailerStatus().enabled) return fail('Email is not set up', 503);

    const file = await resolveServedBytes({ appUrl: pdfUrl });
    if (!file) return fail('PDF file not found on this server', 404);
    if (file.buffer.byteLength > MAX_ATTACHMENT_BYTES) return fail('The PDF is too large to email', 413);

    const result = await sendVoucherCopy({
      form, template, pdf: file.buffer, to, note: parsed.data.note,
      actor: { mobileUserId: mobileUser.id, name: mobileUser.fullName || mobileUser.email },
    });
    return NextResponse.json({ success: true, data: { sentTo: to, sentAt: new Date().toISOString(), accepted: result.accepted, rejected: result.rejected } });
  } catch (error) {
    if (error instanceof MailAttachmentTooLarge) return fail('The PDF is too large to email', 413);
    console.error('[voucher-form send] failed:', error);
    return fail('Failed to send the email', 500);
  }
}
