/** POST /api/detailing/[id]/agreement-signing/retry-stamp — stamp a signed agreement again after a failure. */
import { NextResponse, type NextRequest } from 'next/server';
import { finishStamp } from '@/server/agreementSigning/finishStamp';
import { activeOr404, signingRoute } from '@/server/agreementSigning/routeKit';
import { SigningError } from '@/server/agreementSigning/types';

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return signingRoute(request, context, 'upload', 'retry-stamp', async ctx => {
    const active = await activeOr404(ctx);
    if (active instanceof NextResponse) return active;
    if (active.status !== 'signed' || active.stampStatus === 'done') throw new SigningError('AGREEMENT_SIGN_BAD_STATE');
    const { ok } = await finishStamp(ctx.pool, active.id);
    return NextResponse.json({ success: ok, data: { ok } }, { status: ok ? 200 : 502 });
  });
}
