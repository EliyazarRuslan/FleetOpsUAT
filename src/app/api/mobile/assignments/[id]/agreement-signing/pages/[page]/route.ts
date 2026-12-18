/** GET /api/mobile/assignments/[id]/agreement-signing/pages/[page] — one-based JPEG preview for
 * the sign screen. A `v` naming an earlier (replaced) agreement → 404, never the new pages. */
import { NextResponse, type NextRequest } from 'next/server';
import { getPageImage } from '@/server/agreementSigning/pageImages';
import { mobileSigningRoute } from '@/server/agreementSigning/mobileAccess';
import { phoneSees } from '@/server/agreementSigning/mobileView';
import { notFound } from '@/server/agreementSigning/routeKit';
import { getActiveForJob } from '@/server/agreementSigning/store';

export function GET(request: NextRequest, context: { params: Promise<{ id: string; page: string }> }) {
  return mobileSigningRoute(request, context, 'read', 'page image', async ({ pool, access, params }) => {
    const page = /^[1-9][0-9]{0,2}$/.test(params.page) ? Number(params.page) : 0;
    const row = await getActiveForJob(pool, access.jobId);
    if (!phoneSees(row)) return notFound('No agreement to sign');
    const v = request.nextUrl.searchParams.get('v');
    if (v !== null && v !== row.id) return notFound('Agreement version changed');
    if (page < 1 || page > row.pageCount) return notFound('No such page');
    const image = await getPageImage(row.id, page);
    return new NextResponse(new Uint8Array(image), {
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        // Versioned URLs may be cached (the offline prefetch relies on it); others could outlive a replace.
        'Cache-Control': v === row.id ? 'private, max-age=86400' : 'private, no-store',
      },
    });
  });
}
