import type { NextRequest } from 'next/server';
import { ensureStatementPdf, maskedStatementPdf } from '@/server/accidents/statementPdf';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { fileResponse } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/pdf — render + store the signed statement's
 *      PDF (idempotent; a queued generate waits for its sign: 409 NOT_DRAFT
 *      until then is retried by the queue as SIGNATURE_PENDING).
 * GET  /api/mobile/accidents/[ref]/pdf — stream the MASKED copy (application/pdf, no-store).
 *
 * The phone never receives the full-NRIC insurer copy (spec §3.6): POST makes
 * it for the office, GET hands back the copy with every NRIC as S****567A,
 * only to the creator / assigned job teammate within the access window.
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
  }, 'report-create');
}

export async function GET(request: NextRequest, { params }: Params) {
  return mobileAccidentRoute(request, 'pdf-get', async (user) => {
    const view = await loadMobileReport((await params).ref, user);
    if (view.status !== 'SIGNED') return fail(404, 'This statement has no PDF yet');
    const header = await caseHeader(view.caseId);
    const bytes = await maskedStatementPdf(view, header);
    return fileResponse(bytes, 'application/pdf', `${header.incidentNo ?? 'accident-statement'}.pdf`);
  });
}
