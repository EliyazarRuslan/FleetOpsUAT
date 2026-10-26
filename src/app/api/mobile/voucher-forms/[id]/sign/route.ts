import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { addSignature, getVoucherFormWithOwner, SectionLockedError } from '@/server/vehicleVoucherForms/store';
import { SECTION_LOCKED_CODE } from '@/lib/vehicleVouchers/sectionLocks';
import { ConditionError } from '@/server/vehicleCondition/errors';
import { parseVoucherId, signVoucherSchema } from '@/server/vehicleVoucherForms/schemas';
import { isOwnSignatureUrl, signatureUrlFor, storedSignatureBytes } from '@/server/vehicleVoucherForms/signatureFile';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { WALKAROUND_INCOMPLETE_CODE, WalkaroundIncompleteError } from '@/server/vehicleVoucherForms/walkaroundGate';

/**
 * POST /api/mobile/voucher-forms/[id]/sign — attach one signature.
 *
 * Body: { slotKey, name, clientSignatureId?, signatureClientPhotoId?, url? }.
 * With `signatureClientPhotoId` (always sent by current clients, and the only
 * handle a sign queued offline has) the server derives the PNG's URL from the
 * caller's deterministic upload key and answers 409 SIGNATURE_PENDING —
 * retryable, the offline queue backs off and retries — until that photo has
 * landed. A bare `url` (live path) must sit under the caller's own key prefix
 * (and is likewise pending until readable). The SHA-256 of the stored PNG is
 * recorded on the signature entry (security review M1).
 * The same `clientSignatureId` replayed returns the voucher unchanged.
 * Re-signing a slot replaces it until the slot's leg locks, after which it is
 * 409 SECTION_LOCKED. With damage billing on, a check-in leg whose
 * walk-around set is incomplete is 409 WALKAROUND_INCOMPLETE (`missing`
 * angle codes) — a queued sign is set aside for the sync screen.
 */

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...extra }, { status });

const pending = () => fail('The signature image has not synced yet', 409, { code: 'SIGNATURE_PENDING' });

/**
 * The PNG's URL and the SHA-256 of its stored bytes (recorded on the
 * signature so a later swap of the file is refused at PDF time). Either path
 * answers SIGNATURE_PENDING until the bytes are readable.
 */
async function resolveSignature(
  mobileUserId: string,
  body: { url?: string; signatureClientPhotoId?: string },
): Promise<{ url: string; sha256: string } | { error: NextResponse }> {
  const url = body.signatureClientPhotoId
    ? signatureUrlFor(mobileUserId, body.signatureClientPhotoId)
    : body.url ?? '';
  if (!body.signatureClientPhotoId && !isOwnSignatureUrl(mobileUserId, url)) {
    return { error: fail('Signature URL is not your upload', 400) };
  }
  const bytes = await storedSignatureBytes(url);
  if (!bytes) return { error: pending() };
  return { url, sha256: sha256Hex(bytes) };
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

    const parsed = signVoucherSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(parsed.error.issues[0].message, 400);

    const found = await getVoucherFormWithOwner(id);
    if (!found || found.createdByMobileUser !== mobileUser.id) return fail('Voucher not found', 404);

    const resolved = await resolveSignature(mobileUser.id, parsed.data);
    if ('error' in resolved) return resolved.error;

    const { slotKey, name, clientSignatureId } = parsed.data;
    let updated;
    try {
      updated = await addSignature(
        id,
        { slotKey, name, url: resolved.url, sha256: resolved.sha256, ...(clientSignatureId ? { clientSignatureId } : {}) },
        { mobileUserId: mobileUser.id, name: mobileUser.fullName },
      );
    } catch (error) {
      if (error instanceof SectionLockedError) {
        return fail(error.message, 409, { code: SECTION_LOCKED_CODE, sections: error.sections });
      }
      if (error instanceof WalkaroundIncompleteError) {
        return fail(error.message, 409, { code: WALKAROUND_INCOMPLETE_CODE, sectionKey: error.sectionKey, missing: error.missing });
      }
      if (error instanceof ConditionError && error.code === 'BUSY') return fail(error.message, 503, { code: 'BUSY' });
      // Unknown slot key / rejected URL — a client bug, not a server fault.
      return fail(error instanceof Error ? error.message : 'Invalid signature', 400);
    }

    if (!updated) return fail('Voucher is no longer editable', 409, { code: 'VOUCHER_LOCKED' });
    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error('[voucher-form sign] failed:', error);
    return fail('Failed to sign voucher', 500);
  }
}
