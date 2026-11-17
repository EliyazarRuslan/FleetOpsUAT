import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { findTemplate, getVoucherFormWithOwner, updateVoucherFormDataGuarded } from '@/server/vehicleVoucherForms/store';
import { formRetiredResponse } from '@/server/vehicleVoucherForms/oldForms';
import { SECTION_LOCKED_CODE, SECTION_LOCKED_MESSAGE } from '@/lib/vehicleVouchers/sectionLocks';
import { ConditionError } from '@/server/vehicleCondition/errors';
import { MAX_FORM_DATA_JSON, parseVoucherId, updateVoucherSchema } from '@/server/vehicleVoucherForms/schemas';

/**
 * GET   /api/mobile/voucher-forms/[id] — fetch one of the caller's vouchers.
 * PATCH /api/mobile/voucher-forms/[id] — replace formData while still DRAFT.
 *   A signed leg (section_locks) is read-only. `mode: 'autosave'` (default,
 *   incl. old queued drafts without a mode) drops changes to it and answers
 *   200 with `droppedSections`; `mode: 'strict'` answers 409 SECTION_LOCKED.
 *   Omitted / unchanged locked keys are kept / accepted in both modes.
 *   A voucher saved on a removed form is 409 FORM_RETIRED (GET still reads it).
 *
 * Ownership is enforced on every verb: a voucher created by another CCR reads
 * as 404 rather than 403, so ids can't be probed.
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

    return NextResponse.json({ success: true, data: found.form });
  } catch (error) {
    console.error('[voucher-form GET] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load voucher' },
      { status: 500 },
    );
  }
}

export async function PATCH(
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

    const body = await request.json().catch(() => null);
    const parsed = updateVoucherSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    if (JSON.stringify(parsed.data.formData).length > MAX_FORM_DATA_JSON) {
      return NextResponse.json({ success: false, error: 'Form data too large' }, { status: 400 });
    }

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }
    if (!findTemplate(found.form.voucherType)) return formRetiredResponse();

    let result;
    try {
      result = await updateVoucherFormDataGuarded(id, parsed.data.formData, parsed.data.mode ?? 'autosave');
    } catch (error) {
      if (error instanceof ConditionError && error.code === 'BUSY') {
        // Retryable (a signature is landing) — 503 so the queue retries instead of setting it aside.
        return NextResponse.json({ success: false, error: error.message, code: 'BUSY' }, { status: 503 });
      }
      throw error;
    }
    if (result.status === 'section-locked') {
      return NextResponse.json(
        { success: false, error: SECTION_LOCKED_MESSAGE, code: SECTION_LOCKED_CODE, sections: result.sections },
        { status: 409 },
      );
    }
    if (result.status === 'not-draft') {
      return NextResponse.json(
        { success: false, error: 'Voucher is no longer editable', code: 'VOUCHER_LOCKED' },
        { status: 409 },
      );
    }
    // droppedSections rides on the voucher record so the client (which
    // unwraps `data`) can tell the CCR; it strips it before caching.
    return NextResponse.json({ success: true, data: { ...result.form, droppedSections: result.droppedSections } });
  } catch (error) {
    console.error('[voucher-form PATCH] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update voucher' },
      { status: 500 },
    );
  }
}
