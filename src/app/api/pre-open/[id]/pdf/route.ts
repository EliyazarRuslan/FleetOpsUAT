import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { fileResponse } from '@/server/accidents/mobile/routeParts';
import { fail, preopenRoute } from '@/server/preopen/http';
import { readQcPdf } from '@/server/preopen/qcPdfStore';
import { readHeader } from '@/server/preopen/rows';

/**
 * GET /api/pre-open/[id]/pdf — the signed QC Log Summary, private, no-store.
 * The file sits in the private `preopen-qc` bucket (never public/, never
 * SharePoint, refused by /uploads and /api/media); this route is the only
 * staff way in. Module view. The header is read on the write pool (fresh
 * right after a sign-off).
 */
type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  return preopenRoute(request, 'qc-pdf', { actions: [] }, async () => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const pool = await getPool();
    const header = await readHeader(() => pool.request(), id.data);
    if (!header) return fail(404, 'Not found');
    if (!header.qcPdfUrl) return fail(404, 'This pre-open check has not been signed off yet', { code: 'NOT_SIGNED' });
    const bytes = await readQcPdf(id.data, header.qcPdfUrl);
    if (!bytes) return fail(404, 'PDF file not found on this server', { code: 'PDF_MISSING' });
    return fileResponse(bytes, 'application/pdf', `${header.ref}.pdf`);
  });
}
