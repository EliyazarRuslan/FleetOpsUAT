import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { fileResponse } from '@/server/accidents/mobile/routeParts';
import { readHeader } from '@/server/damageBilling/assessmentRows';
import { damageRoute, fail } from '@/server/damageBilling/http';
import { readSettlementPdf } from '@/server/damageBilling/settlementPdf';

/**
 * GET /api/damage-assessments/[id]/pdf — the signed Settlement Statement,
 * private, no-store. The file sits in the private `damage-settlements`
 * bucket (never public/, never SharePoint, refused by /uploads and
 * /api/media); this route is the only staff way in. damage:assess or damage:send.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'pdf', { actions: ['damage:assess', 'damage:send'] }, async () => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const pool = await getPool();
    const header = await readHeader(() => pool.request(), id.data);
    if (!header) return fail(404, 'Not found');
    if (!header.pdfUrl) return fail(404, 'This settlement has not been signed yet', { code: 'NOT_SIGNED' });
    const bytes = await readSettlementPdf(id.data, header.pdfUrl);
    if (!bytes) return fail(404, 'PDF file not found on this server', { code: 'PDF_MISSING' });
    return fileResponse(bytes, 'application/pdf', `${header.ref}.pdf`);
  });
}
