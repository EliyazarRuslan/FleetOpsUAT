// GET /api/vendor/jobs?bucket=ACTION|PENDING|AUTHORISED|HISTORY&page=1 — this
// vendor's jobs in one home bucket (spec §9), 50 per page.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { vendorErrorResponse } from '@/server/vendorPortal/apiError';
import { listVendorJobs, MAX_PAGE, PAGE_SIZE } from '@/server/vendorPortal/repository';

const querySchema = z.object({
  bucket: z.enum(['ACTION', 'PENDING', 'AUTHORISED', 'HISTORY']).default('ACTION'),
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
}).strict();

export async function GET(req: NextRequest) {
  const guard = await requireVendor(req);
  if ('response' in guard) return guard.response;
  try {
    const q = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!q.success) return vendorJson({ success: false, error: 'Invalid request' }, { status: 400 });
    const { rows, total } = await listVendorJobs(guard.principal.vendorId, q.data);
    return vendorJson({ success: true, data: rows, meta: { total, page: q.data.page, limit: PAGE_SIZE } });
  } catch (error) {
    return vendorErrorResponse(error, 'jobs list');
  }
}
