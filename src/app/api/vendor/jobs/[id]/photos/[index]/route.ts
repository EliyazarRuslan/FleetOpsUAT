// GET /api/vendor/jobs/[id]/photos/[index] — vendor-scoped CCR photo proxy
// (plan Task 2.12). The photo is picked by index from the job this vendor can
// read — never from a client-supplied URL — and streamed through the same
// storage reader as /api/uploads/*. Anything missing, out of range, other
// vendor's or not an image is a plain 404.
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { getVendorJob } from '@/server/vendorPortal/repository';
import { readVendorPhoto } from '@/server/vendorPortal/photoProxy';

const paramsSchema = z.object({
  id: z.string().trim().min(1).max(100),
  index: z.string().regex(/^(0|[1-9]\d{0,3})$/u).transform(Number),
});
const notFound = () => vendorJson({ success: false, error: 'Photo not found' }, { status: 404 });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; index: string }> }) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  try {
    const p = paramsSchema.safeParse(await params);
    if (!p.success) return notFound();
    const job = await getVendorJob(guard.principal.vendorId, p.data.id);
    const url = job?.photoUrls[p.data.index];
    if (!url) return notFound();
    const photo = await readVendorPhoto(url);
    if (!photo) return notFound();
    return new NextResponse(new Uint8Array(photo.buffer), {
      headers: {
        'Content-Type': photo.contentType,
        'Content-Length': String(photo.buffer.length),
        'Cache-Control': 'private, max-age=300',
        // The bytes depend on the vendor session cookie: never reuse them across sessions.
        Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
      },
    });
  } catch (error) {
    console.error('[vendor-portal] photo proxy failed:', error);
    return vendorJson({ success: false, error: 'An unexpected error occurred' }, { status: 500 });
  }
}
