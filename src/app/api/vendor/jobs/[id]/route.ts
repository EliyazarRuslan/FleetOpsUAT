// GET /api/vendor/jobs/[id] — one of this vendor's jobs (spec §9). CCR photos
// are returned as this portal's own proxy URLs, never the storage URLs.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { getVendorJob } from '@/server/vendorPortal/repository';

const paramsSchema = z.object({ id: z.string().trim().min(1).max(100) });
const notFound = () => vendorJson({ success: false, error: 'Job not found' }, { status: 404 });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  try {
    const p = paramsSchema.safeParse(await params);
    if (!p.success) return notFound();
    const job = await getVendorJob(guard.principal.vendorId, p.data.id);
    if (!job) return notFound();
    const { photoUrls, ...rest } = job;
    const base = `/api/vendor/jobs/${encodeURIComponent(job.workshopJobId)}/photos`;
    const photos = photoUrls.map((_, index) => ({ index, url: `${base}/${index}` }));
    return vendorJson({ success: true, data: { ...rest, photos } });
  } catch (error) {
    return vendorErrorResponse(error, 'job detail');
  }
}
