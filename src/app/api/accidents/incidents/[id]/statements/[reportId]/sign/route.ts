import type { NextRequest } from 'next/server';
import { signReport } from '@/server/accidents/reportLifecycle';
import { ensureStatementPdf } from '@/server/accidents/statementPdf';
import { declaredLengthError, UPLOAD_CAP } from '@/server/accidents/mobile/routeParts';
import { storeSignaturePng } from '@/server/accidents/web/files';
import { fail, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';
import { loadCaseStatement, requireDraft } from '@/server/accidents/web/statements';

/**
 * POST /api/accidents/incidents/[id]/statements/[reportId]/sign — multipart
 * { driver: PNG, policyholder?: PNG } drawn on the office pad with the driver
 * present. The server stores each PNG (metadata stripped) in the refused
 * accident bucket and hashes the stored bytes; the store then re-verifies
 * them, runs the strict SAS validation (400 INVALID with field issues) and
 * locks the statement. The witness is the signed-in staff user. The PDF is
 * made straight after (a failure there leaves the statement signed; the PDF
 * route makes it on demand). Needs accidents:report-create; 10 / 15 min.
 */
const SIGN_LIMIT = { max: 10, windowMs: 15 * 60 * 1000 };

async function pngPart(form: FormData, name: string): Promise<Buffer | null> {
  const entry = form.get(name);
  if (!entry || typeof entry === 'string') return null;
  return Buffer.from(await (entry as File).arrayBuffer());
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  return staffAccidentRoute(request, 'statement-sign', 'report-create', async (user) => {
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    requireDraft(view);
    const limited = await staffRateLimited('sign', user.userId, SIGN_LIMIT);
    if (limited) return limited;
    const tooBig = declaredLengthError(request, UPLOAD_CAP.signatures);
    if (tooBig) return tooBig;
    const form = await request.formData().catch(() => null);
    const driverPng = form ? await pngPart(form, 'driver') : null;
    if (!form || !driverPng) return fail(400, 'The driver must sign', { code: 'INVALID' });
    const holderPng = await pngPart(form, 'policyholder');

    const [driver, policyholder] = await Promise.all([
      storeSignaturePng(reportId, user.userId, driverPng, header.vehicleNo),
      holderPng ? storeSignaturePng(reportId, user.userId, holderPng, header.vehicleNo) : Promise.resolve(undefined),
    ]);
    const witness = { name: (user.fullName || user.email).trim().slice(0, 200) };
    // The PDF needs the signed row, so it runs only once signing resolved.
    const out = await signReport(reportId, { driver, ...(policyholder ? { policyholder } : {}), witness }, staffActor(user))
      .then(async ({ signedAt }) => ({
        signedAt,
        pdfReady: await ensureStatementPdf(reportId, header).then(
          () => true,
          (e: unknown) => { console.error('[accidents web] PDF after signing failed:', e); return false; },
        ),
      }));
    return ok({ id: reportId, signedAt: out.signedAt, pdfReady: out.pdfReady });
  });
}
