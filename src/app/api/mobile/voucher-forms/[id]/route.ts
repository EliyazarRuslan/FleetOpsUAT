import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVoucherFormWithOwner, updateVoucherFormData } from '@/server/vehicleVoucherForms/store';
import { MAX_FORM_DATA_JSON, parseVoucherId, updateVoucherSchema } from '@/server/vehicleVoucherForms/schemas';

/**
 * GET   /api/mobile/voucher-forms/[id] — fetch one of the caller's vouchers.
 * PATCH /api/mobile/voucher-forms/[id] — replace formData while still DRAFT.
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

    const updated = await updateVoucherFormData(id, parsed.data.formData, { expectStatus: 'DRAFT' });
    if (!updated) {
      return NextResponse.json(
        { success: false, error: 'Voucher is no longer editable', code: 'VOUCHER_LOCKED' },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('[voucher-form PATCH] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update voucher' },
      { status: 500 },
    );
  }
}
