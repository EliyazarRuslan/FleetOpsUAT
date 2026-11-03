import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { signReport } from '@/server/accidents/reportLifecycle';
import { signatureUrlFor, storedSignatureBytes } from '@/server/vehicleVoucherForms/signatureFile';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, jsonBody, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { actorOf, clientIdSchema, witnessName } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/sign — { driver: {clientPhotoId}, policyholder?: {clientPhotoId} }.
 *
 * The signature PNGs were uploaded by the pad through /api/mobile/photos under
 * the caller's own deterministic keys; the server derives each url from its
 * clientPhotoId and hashes the stored bytes (voucher rule) — 409
 * SIGNATURE_PENDING until a queued PNG has landed. The witness is the signed-in
 * CCR (never a client-typed name). Strict validation of the whole statement
 * happens in the store: 400 INVALID with field issues. Signing locks the
 * statement; a replay of the same signing answers 200.
 */
const SIGN_LIMIT = { max: 10, windowMs: 15 * 60 * 1000 };
const signer = z.strictObject({ clientPhotoId: clientIdSchema });
const bodySchema = z.strictObject({ driver: signer, policyholder: signer.optional() });

async function resolve(mobileUserId: string, clientPhotoId: string) {
  const url = signatureUrlFor(mobileUserId, clientPhotoId);
  const bytes = await storedSignatureBytes(url);
  return bytes ? { url, sha256: sha256Hex(bytes) } : null;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  return mobileAccidentRoute(request, 'sign', async (user) => {
    const parsed = bodySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'The driver must sign', { code: 'INVALID' });
    const view = await loadMobileReport((await params).ref, user);
    const driverUrl = signatureUrlFor(user.id, parsed.data.driver.clientPhotoId);
    const signedDriver = view.signatures?.entries.find((e) => e.role === 'DRIVER')?.url;
    if (view.status === 'SIGNED' && signedDriver === driverUrl) return ok({ id: view.id, signedAt: view.signedAt });
    const limited = await rateLimited('sign', user.id, SIGN_LIMIT);
    if (limited) return limited;

    const [driver, policyholder] = await Promise.all([
      resolve(user.id, parsed.data.driver.clientPhotoId),
      parsed.data.policyholder ? resolve(user.id, parsed.data.policyholder.clientPhotoId) : Promise.resolve(undefined),
    ]);
    if (!driver || policyholder === null) {
      return fail(409, 'The signature image has not synced yet', { code: 'SIGNATURE_PENDING' });
    }
    const out = await signReport(view.id, { driver, ...(policyholder ? { policyholder } : {}), witness: { name: witnessName(user) } }, actorOf(user));
    return ok({ id: view.id, signedAt: out.signedAt });
  }, 'report-create');
}
