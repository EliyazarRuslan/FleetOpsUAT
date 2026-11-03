import type { NextRequest } from 'next/server';
import { recordNricAccess } from '@/server/accidents/reportLifecycle';
import { ensureStatementPdf, maskedStatementPdf, readStatementPdf } from '@/server/accidents/statementPdf';
import { fileResponse } from '@/server/accidents/mobile/routeParts';
import { fail, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';
import { nricGate } from '@/server/accidents/web/nricGate';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * GET  /api/accidents/incidents/[id]/statements/[reportId]/pdf — the signed
 *      statement PDF, private, no-store (spec §3.6):
 *        default        the MASKED copy (NRICs as S****567A) — module view;
 *        ?variant=full  the insurer copy with clear NRICs — accidents:reveal-nric,
 *                       the reveal rate budget, and an NRIC_REVEAL (PDF_FULL)
 *                       event written before the bytes leave.
 * POST — make the full copy now if signing could not (idempotent). Module view; 20 / 15 min.
 * Both files sit in the private accident bucket; this route is the only staff way in.
 */
type Params = { params: Promise<{ id: string; reportId: string }> };
const PDF_LIMIT = { max: 20, windowMs: 15 * 60 * 1000 };

export async function GET(request: NextRequest, { params }: Params) {
  return staffAccidentRoute(request, 'statement-pdf', null, async (user) => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    if (view.status !== 'SIGNED') return fail(404, 'This statement has no PDF yet');
    if (request.nextUrl.searchParams.get('variant') !== 'full') {
      return fileResponse(await maskedStatementPdf(view, header), 'application/pdf', `${header.incidentNo}.pdf`);
    }
    const denied = await nricGate(user);
    if (denied) return denied;
    const pdfUrl = view.pdfUrl ?? (await ensureStatementPdf(reportId, header));
    const bytes = await readStatementPdf({ ...view, pdfUrl });
    if (!bytes) return fail(404, 'PDF file not found on this server');
    await recordNricAccess(id, 'PDF_FULL', 'Full-NRIC statement PDF opened', staffActor(user));
    return fileResponse(bytes, 'application/pdf', `${header.incidentNo}-full.pdf`);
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
