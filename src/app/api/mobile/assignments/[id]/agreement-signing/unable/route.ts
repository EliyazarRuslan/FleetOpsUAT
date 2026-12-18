/**
 * POST /api/mobile/assignments/[id]/agreement-signing/unable — the CCR could
 * not get the signature (refused, signatory absent, other + note). Same replay
 * and state rules as sign; no image involved.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { unableBodySchema } from '@/server/agreementSigning/schemas';
import { mobileFail, mobileSigningRoute, mobileStateError } from '@/server/agreementSigning/mobileAccess';
import { auditMobileSigning } from '@/server/agreementSigning/mobileAudit';
import { mobileStatus } from '@/server/agreementSigning/mobileView';
import { readJson } from '@/server/agreementSigning/routeKit';
import { getById, recordUnable } from '@/server/agreementSigning/store';
import type { SigningRow } from '@/server/agreementSigning/types';

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return mobileSigningRoute(request, context, 'write', 'unable', async ({ mobileUser, pool, access }) => {
    const body = unableBodySchema.parse(await readJson(request));
    const row = await getById(pool, body.signingId);
    if (!row || row.jobId !== access.jobId) return mobileFail('Agreement not found', 404);
    const ok = (signing: SigningRow) => NextResponse.json({ success: true, data: { signing: mobileStatus(signing) } });
    if (row.clientSignId === body.clientId) return ok(row);
    const blocked = mobileStateError(row, body.originalSha256);
    if (blocked) throw blocked;
    if (!access.canSign) return mobileFail('You have no open handover visit on this job', 409, 'AGREEMENT_SIGN_NOT_OPEN_RENTAL');
    const witness = { mobileUserId: mobileUser.id, name: mobileUser.fullName || mobileUser.email };
    const { replay, row: updated } = await recordUnable(pool, {
      signingId: row.id,
      originalSha256: body.originalSha256,
      clientId: body.clientId,
      reason: body.reason,
      note: body.note || null,
      witness,
    });
    if (!replay) auditMobileSigning(updated, 'AGREEMENT_UNABLE', witness, { reason: body.reason, note: body.note || null });
    return ok(updated);
  });
}
