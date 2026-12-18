/** GET /api/detailing/[id]/agreement-signing/pages/[page] — one-based JPEG preview of the active signing's original. */
import { NextResponse, type NextRequest } from 'next/server';
import { getPageImage } from '@/server/agreementSigning/pageImages';
import { activeOr404, notFound, signingRoute } from '@/server/agreementSigning/routeKit';

export function GET(request: NextRequest, context: { params: Promise<{ id: string; page: string }> }) {
  return signingRoute(request, context, 'view', 'page image', async ctx => {
    const page = /^[1-9][0-9]{0,2}$/.test(ctx.params.page) ? Number(ctx.params.page) : 0;
    const active = await activeOr404(ctx);
    if (active instanceof NextResponse) return active;
    const v = request.nextUrl.searchParams.get('v');
    if (v !== null && v !== active.id) return notFound('Agreement version changed');
    if (page < 1 || page > active.pageCount) return notFound('No such page');
    const image = await getPageImage(active.id, page);
    return new NextResponse(new Uint8Array(image), {
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        // Only a URL versioned with this signing may be cached; anything else could outlive a replace.
        'Cache-Control': v === active.id ? 'private, max-age=300' : 'private, no-store',
      },
    });
  });
}
