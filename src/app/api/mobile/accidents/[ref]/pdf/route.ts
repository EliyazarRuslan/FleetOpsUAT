import type { NextRequest } from 'next/server';
import { ensureStatementPdf, readStatementPdf } from '@/server/accidents/statementPdf';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { fileResponse } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/pdf — render + store the signed statement's
 *      PDF (idempotent; a queued generate waits for its sign: 409 NOT_DRAFT
 *      until then is retried by the queue as SIGNATURE_PENDING).
 * GET  /api/mobile/accidents/[ref]/pdf — stream it (application/pdf, no-store).
 *
 * The PDF carries full NRICs: it is never reachable at a public /uploads url
 * (refused bucket) — only here, for the creator / assigned job teammate.
 */
const PDF_LIMIT = { max: 20, windowMs: 15 * 60 * 1000 };
type Params = { params: Promise<{ ref: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'pdf', async (user) => {
    const view = await loadMobileReport((await params).ref, user);
    if (view.status === 'DRAFT') return fail(409, 'Waiting for the signature to sync', { code: 'SIGNATURE_PENDING' });
    if (view.status !== 'SIGNED') return fail(409, 'This statement was voided', { code: 'NOT_DRAFT' });
    if (!view.pdfUrl) {
      const limited = await rateLimited('pdf', user.id, PDF_LIMIT);
      if (limited) return limited;
      await ensureStatementPdf(view.id, await caseHeader(view.caseId));
    }
    return ok({ id: view.id, ready: true });
  });
}

export async function GET(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'pdf-get', async (user) => {
    const view = await loadMobileReport((await params).ref, user);
    const bytes = view.status === 'SIGNED' ? await readStatementPdf(view.pdfUrl) : null;
    if (!bytes) return fail(404, 'This statement has no PDF yet');
    const { incidentNo } = await caseHeader(view.caseId);
    return fileResponse(bytes, 'application/pdf', `${incidentNo ?? 'accident-statement'}.pdf`);
  });
}
