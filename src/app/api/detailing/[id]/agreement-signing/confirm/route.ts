/** POST /api/detailing/[id]/agreement-signing/confirm — `{ signPage, box }`: placing → awaiting. */
import { NextResponse, type NextRequest } from 'next/server';
import { signingView } from '@/server/agreementSigning/dashboardView';
import { activeOr404, readJson, signingRoute } from '@/server/agreementSigning/routeKit';
import { confirmBodySchema } from '@/server/agreementSigning/schemas';
import { confirmPlacement } from '@/server/agreementSigning/store';

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return signingRoute(request, context, 'upload', 'confirm', async ctx => {
    const body = confirmBodySchema.parse(await readJson(request));
    const active = await activeOr404(ctx);
    if (active instanceof NextResponse) return active;
    const row = await confirmPlacement(ctx.pool, active.id, body, String(ctx.user.userId));
    return NextResponse.json({ success: true, data: signingView(row) });
  });
}
