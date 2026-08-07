import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { addSignature, getVoucherFormWithOwner } from '@/server/vehicleVoucherForms/store';
import { parseVoucherId, signVoucherSchema } from '@/server/vehicleVoucherForms/schemas';

/**
 * POST /api/mobile/voucher-forms/[id]/sign — attach one signature.
 *
 * Body: { slotKey, name, url } where `url` is the /uploads/ PNG the signature
 * pad already uploaded. Re-signing the same slot replaces it, so a customer
 * can redo a bad signature before the PDF is generated.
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

    const body = await request.json().catch(() => null);
    const parsed = signVoucherSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) {
      return NextResponse.json({ success: false, error: 'Voucher not found' }, { status: 404 });
    }

    let updated;
    try {
      updated = await addSignature(id, parsed.data);
    } catch (error) {
      // Unknown slot key / rejected URL — a client bug, not a server fault.
      return NextResponse.json(
        { success: false, error: error instanceof Error ? error.message : 'Invalid signature' },
        { status: 400 },
      );
    }

    if (!updated) {
      return NextResponse.json(
        { success: false, error: 'Voucher is no longer editable', code: 'VOUCHER_LOCKED' },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('[voucher-form sign] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to sign voucher' },
      { status: 500 },
    );
  }
}
