import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormForCaller, voucherCallerOf } from '@/server/vehicleVoucherForms/access';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { voucherTemplateOf } from '@/lib/vehicleVouchers/noReplacement';
import { generateVoucherSchema, parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { issueVoucher } from '@/server/vehicleVoucherForms/issue';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { isPreopenTemplateId } from '@/lib/vehicleVouchers/catalog';
import { ensurePreopenCheck } from '@/server/preopen/create';

/**
 * POST /api/mobile/voucher-forms/[id]/generate
 *
 * Issues the voucher PDF for the stages signed so far (see issueVoucher):
 * while a stage is still unsigned the voucher stays DRAFT and `pdf_url` points
 * at the interim PDF (`final: false`); once every required signature is in it
 * is finalised as before — SIGNED, `final: true`. The PDF is stored alongside
 * the other mobile uploads and swapped into the detailing job's attachments.
 *
 * Idempotent: the file name comes from the set of signatures, so an offline
 * replay answers the same pdfUrl without a second document; a SIGNED voucher
 * returns its stored PDF.
 *
 * Body (optional): `{ awaitSignatures?: true, expectSlots?: string[] }` — sent
 * by a generate queued offline behind its signs. A signature it expects that is
 * not on the server yet answers 409 SIGNATURE_PENDING (retryable) instead of
 * issuing a PDF without that stage. No signed stage at all is 400
 * SIGNATURE_REQUIRED (409 SIGNATURE_PENDING when queued).
 *
 * A signed stage that captures condition but has no odometer + fuel / EV
 * reading saved answers 409 STAGE_INCOMPLETE — the voucher is not issued
 * without its readings.
 *
 * Pre-open QC (plan Task 2.8): a SIGNED `pre-open-check` voucher also becomes
 * an fc_preopen_checks row on every path that answers with the final document
 * (fresh, already-SIGNED replay, lost race). ensurePreopenCheck is idempotent
 * on the voucher id and never fails the response; the flag and the voucher
 * type are checked here first, so other vouchers and flag-off are untouched.
 */

/** Creates the pre-open check for a signed pre-open voucher. Never rejects. */
const ensurePreopen = (form: { id: number; voucherType: string }): Promise<unknown> =>
  isPreopenTemplateId(form.voucherType) && preopenQcEnabled()
    ? ensurePreopenCheck(form.id).catch((e) => console.error('[preopen] ensurePreopenCheck failed', form.id, e))
    : Promise.resolve();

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

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }

    const outcome = await issueVoucher({
      form: found.form,
      template: voucherTemplateOf(findTemplate(found.form.voucherType), found.form),
      mobileUserId: mobileUser.id,
      caller: voucherCallerOf(mobileUser),
      awaitSignatures: body.data.awaitSignatures === true,
      expectSlots: body.data.expectSlots,
      signaturesText: found.signaturesText,
    });
    if (outcome.kind === 'refused') {
      const { status, error, code, slots } = outcome;
      return NextResponse.json(
        { success: false, error, ...(code ? { code } : {}), ...(slots ? { slots } : {}) },
        { status },
      );
    }
    const { pdfUrl, voucher, final } = outcome;
    if (final) await ensurePreopen(voucher);
    return NextResponse.json({ success: true, data: { pdfUrl, voucher, final } });
  } catch (error) {
    console.error('[voucher-form generate] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate voucher PDF' },
      { status: 500 },
    );
  }
}
