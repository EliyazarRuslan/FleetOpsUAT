import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { stripControlChars } from '@/lib/text/sanitize';
import { logAudit } from '@/server/audit';
import { getVoucherFormForCaller, voucherCallerOf } from '@/server/vehicleVoucherForms/access';
import { parseVoucherId } from '@/server/vehicleVoucherForms/schemas';
import { voidUnsignedDraft } from '@/server/vehicleVoucherForms/store';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

/**
 * POST /api/mobile/voucher-forms/[id]/void   { reason }
 *
 * Void one of the caller's vouchers that was started by mistake (the wrong
 * form, the wrong job). Only a DRAFT with nothing signed and no PDF issued:
 * once a stage is signed the customer holds a copy and its condition is other
 * vouchers' baseline, so that is the office's call, not a phone button.
 * The reason is kept in the audit trail (VOUCHER_VOIDED). Voiding a voucher
 * that is already void answers 200 — a retried press is not an error.
 * Access is the voucher routes' one rule; anything else reads as 404.
 */
const bodySchema = z.object({
  reason: z.string().max(500).transform((s) => stripControlChars(s).trim()).pipe(z.string().min(1, 'Give a reason')),
});
const VOID_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 } as const;

const SIGNED_MESSAGE = 'This voucher has a signed stage, so it can’t be voided here. Ask the office.';
const CHANGED_MESSAGE = 'This voucher was changed just now. Reload it and try again.';

const fail = (error: string, status: number, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

/** Anything on the voucher a signature leaves behind. */
function hasSignedStage(form: VehicleVoucherForm): boolean {
  return form.signatures.length > 0 || Boolean(form.pdfUrl) || Object.keys(form.sectionLocks ?? {}).length > 0;
}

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
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Give a reason', 400);

    const limit = await checkRateLimit(`voucher-void:${mobileUser.id}`, VOID_LIMIT);
    if (!limit.allowed) return fail('Too many voids — try again later', 429);

    const found = await getVoucherFormForCaller(id, mobileUser);
    if (!found) return fail('Voucher not found', 404);
    if (found.form.status === 'VOID') return NextResponse.json({ success: true, data: found.form });
    if (found.form.status !== 'DRAFT' || hasSignedStage(found.form)) return fail(SIGNED_MESSAGE, 409, 'VOUCHER_SIGNED');

    const voided = await voidUnsignedDraft(id, found.signaturesText);
    if (!voided) return fail(CHANGED_MESSAGE, 409, 'VOUCHER_CHANGED');

    const actor = voucherCallerOf(mobileUser);
    void logAudit({
      userId: 0,
      userEmail: `mobile:${actor.mobileUserId}`,
      userName: actor.name,
      action: 'UPDATE',
      module: 'vehicle-vouchers',
      recordTable: 'fc_vehicle_voucher_forms',
      recordId: String(id),
      fieldName: 'VOUCHER_VOIDED',
      oldValue: 'DRAFT',
      newValue: 'VOID',
      summary: `VOUCHER_VOIDED ${voided.voucherNo}: ${parsed.data.reason}`,
    }).catch((e) => console.error('[voucher-forms] audit VOUCHER_VOIDED failed:', e));

    return NextResponse.json({ success: true, data: voided });
  } catch (error) {
    console.error('[voucher-form void] failed:', error);
    return fail('Failed to void the voucher', 500);
  }
}
