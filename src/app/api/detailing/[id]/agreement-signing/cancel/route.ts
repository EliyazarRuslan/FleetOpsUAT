/** POST /api/detailing/[id]/agreement-signing/cancel — drop a signing still being placed; the PDF stays attached. */
import { NextResponse, type NextRequest } from 'next/server';
import { activeOr404, signingRoute } from '@/server/agreementSigning/routeKit';
import { cancelPlacing } from '@/server/agreementSigning/store';

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return signingRoute(request, context, 'upload', 'cancel', async ctx => {
    const active = await activeOr404(ctx);
    if (active instanceof NextResponse) return active;
    await cancelPlacing(ctx.pool, active.id, String(ctx.user.userId));
    return NextResponse.json({ success: true, data: { id: active.id } });
  });
}
