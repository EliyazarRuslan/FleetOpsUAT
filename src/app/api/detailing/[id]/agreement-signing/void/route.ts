/** POST /api/detailing/[id]/agreement-signing/void — `{ reason }`: signed|unable → voided (sensitive action). */
import { NextResponse, type NextRequest } from 'next/server';
import { signingView } from '@/server/agreementSigning/dashboardView';
import { activeOr404, readJson, signingRoute } from '@/server/agreementSigning/routeKit';
import { voidBodySchema } from '@/server/agreementSigning/schemas';
import { voidSigning } from '@/server/agreementSigning/store';

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return signingRoute(request, context, 'void', 'void', async ctx => {
    const { reason } = voidBodySchema.parse(await readJson(request));
    const active = await activeOr404(ctx);
    if (active instanceof NextResponse) return active;
    const row = await voidSigning(ctx.pool, active.id, reason, String(ctx.user.userId));
    return NextResponse.json({ success: true, data: signingView(row) });
  });
}
