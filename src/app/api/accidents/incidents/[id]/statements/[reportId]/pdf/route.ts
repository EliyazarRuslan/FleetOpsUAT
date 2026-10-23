import type { NextRequest } from 'next/server';
import { ensureStatementPdf, readStatementPdf } from '@/server/accidents/statementPdf';
import { fileResponse } from '@/server/accidents/mobile/routeParts';
import { fail, ok, staffAccidentRoute, staffRateLimited } from '@/server/accidents/web/http';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * GET  /api/accidents/incidents/[id]/statements/[reportId]/pdf — the signed
 *      statement PDF (full NRICs — insurer copy): application/pdf, private, no-store.
 * POST — make it now if signing could not (idempotent). Module view; 20 / 15 min.
 * The file sits in the refused accident bucket; this route is the only staff way in.
 */
type Params = { params: Promise<{ id: string; reportId: string }> };
const PDF_LIMIT = { max: 20, windowMs: 15 * 60 * 1000 };

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-pdf', null, async () => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    const bytes = view.status === 'SIGNED' ? await readStatementPdf(view.pdfUrl) : null;
    if (!bytes) return fail(404, 'This statement has no PDF yet');
    return fileResponse(bytes, 'application/pdf', `${header.incidentNo}.pdf`);
  });
}

export async function POST(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-pdf-make', null, async (user) => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    if (view.status !== 'SIGNED') return fail(409, 'Sign the statement first', { code: 'NOT_SIGNED' });
    if (!view.pdfUrl) {
      const limited = await staffRateLimited('pdf', user.userId, PDF_LIMIT);
      if (limited) return limited;
      await ensureStatementPdf(reportId, header);
    }
    return ok({ id: reportId, ready: true });
  });
}
