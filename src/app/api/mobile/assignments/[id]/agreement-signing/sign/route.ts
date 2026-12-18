/**
 * POST /api/mobile/assignments/[id]/agreement-signing/sign — the customer's
 * signature, witnessed by the calling CCR.
 *
 * Order: replay of the same clientSignId → 200 with current state; a final
 * state (replaced, voided, already signed) → 409 with its code; caller holds
 * no open handover visit → 409 AGREEMENT_SIGN_NOT_OPEN_RENTAL; signature PNG
 * not uploaded yet → 409 SIGNATURE_PENDING (retryable). The answer goes back
 * at once; stamping the PDF runs after the response.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { signBodySchema } from '@/server/agreementSigning/schemas';
import { mobileFail, mobileSigningRoute, mobileStateError } from '@/server/agreementSigning/mobileAccess';
import { mobileStatus } from '@/server/agreementSigning/mobileView';
import { finishStamp } from '@/server/agreementSigning/finishStamp';
import { stampRetryDue } from '@/server/agreementSigning/stampRetry';
import { auditMobileSigning } from '@/server/agreementSigning/mobileAudit';
import { readJson, runAfter } from '@/server/agreementSigning/routeKit';
import { getById, recordSign } from '@/server/agreementSigning/store';
import type { SigningRow } from '@/server/agreementSigning/types';
import { signatureUrlFor, storedSignatureBytes } from '@/server/vehicleVoucherForms/signatureFile';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import type { sql } from '@/lib/db';

function answer(pool: sql.ConnectionPool, row: SigningRow, fresh: boolean): NextResponse {
  // A fresh sign stamps now; a replay picks up a stamp that failed or never finished (process restart).
  const stamp = fresh ? row.status === 'signed' && row.stampStatus === 'pending' : stampRetryDue(row);
  if (stamp) runAfter(() => finishStamp(pool, row.id));
  return NextResponse.json({ success: true, data: { signing: mobileStatus(row) } });
}

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return mobileSigningRoute(request, context, 'write', 'sign', async ({ mobileUser, pool, access }) => {
    const body = signBodySchema.parse(await readJson(request));
    const row = await getById(pool, body.signingId);
    if (!row || row.jobId !== access.jobId) return mobileFail('Agreement not found', 404);
    if (row.clientSignId === body.clientSignId) return answer(pool, row, false);
    const blocked = mobileStateError(row, body.originalSha256);
    if (blocked) throw blocked;
    if (!access.canSign) return mobileFail('You have no open handover visit on this job', 409, 'AGREEMENT_SIGN_NOT_OPEN_RENTAL');

    const signatureUrl = signatureUrlFor(mobileUser.id, body.signatureClientPhotoId);
    const png = await storedSignatureBytes(signatureUrl);
    if (!png) return mobileFail('The signature image has not synced yet', 409, 'SIGNATURE_PENDING');

    const witness = { mobileUserId: mobileUser.id, name: mobileUser.fullName || mobileUser.email };
    const { replay, row: signed } = await recordSign(pool, {
      signingId: row.id,
      originalSha256: body.originalSha256,
      clientSignId: body.clientSignId,
      witness,
      signer: {
        name: body.name,
        designation: body.designation,
        nric: body.noNric === true ? { noNric: true, idNote: body.idNote } : { last4: body.nricLast4 },
      },
      signatureUrl,
      signatureSha256: sha256Hex(png),
      signedAtDevice: new Date(body.signedAt),
    });
    // A replay that raced past the check above (store lock) is answered like one: no audit, no new stamp.
    if (!replay) {
      auditMobileSigning(signed, 'AGREEMENT_SIGNED', witness, {
        signer: body.name, designation: body.designation, noNric: body.noNric === true, page: signed.signPage,
      });
    }
    return answer(pool, signed, !replay);
  });
}
