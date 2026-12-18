/**
 * POST /api/detailing/[id]/agreement-signing/replace — multipart `file`.
 * Swaps the PDF of a signing that is still awaiting the customer. Every check
 * runs before the new file is stored; the old row becomes `replaced` and a new
 * placing row starts, so staff confirm the box again.
 */
import { isPdfFile } from '@/lib/agreementSigning/pdfCandidate';
import { NextResponse, type NextRequest } from 'next/server';
import { logActionAudit } from '@/server/audit';
import { attachToJob, fileStem, jobPlate, storeJobPdf } from '@/server/agreementSigning/jobFiles';
import { activeOr404, signingRoute } from '@/server/agreementSigning/routeKit';
import { replaceSigning } from '@/server/agreementSigning/store';
import { SigningError } from '@/server/agreementSigning/types';
import { checkJobEligible, MAX_SIGNING_BYTES, validateSigningPdf } from '@/server/agreementSigning/upload';

const bad = (error: string, code?: string) =>
  NextResponse.json({ success: false, ...(code ? { code } : {}), error }, { status: 400 });

async function pdfFrom(request: NextRequest): Promise<File | NextResponse> {
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return bad('No file provided');
  if (!isPdfFile(file, true)) return bad('Replace with a PDF.');
  if (file.size <= 0) return bad('The file is empty.');
  if (file.size > MAX_SIGNING_BYTES) return bad('PDFs over 9 MB cannot be signed.', 'AGREEMENT_SIGN_TOO_LARGE');
  return file;
}

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return signingRoute(request, context, 'upload', 'replace', async ctx => {
    const file = await pdfFrom(request);
    if (file instanceof NextResponse) return file;
    const active = await activeOr404(ctx);
    if (active instanceof NextResponse) return active;
    if (active.status !== 'awaiting') throw new SigningError('AGREEMENT_SIGN_BAD_STATE');
    const ineligible = await checkJobEligible(ctx.pool, ctx.jobId);
    if (ineligible) return bad(ineligible.error.message, ineligible.error.code);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await validateSigningPdf(bytes);
    if ('error' in pdf) return bad(pdf.error.message, pdf.error.code);

    const actor = String(ctx.user.userId);
    const stored = await storeJobPdf({
      jobId: ctx.jobId, plate: await jobPlate(ctx.pool, ctx.jobId), bytes,
      storedName: `${fileStem(file.name)}.pdf`, caption: `Detailing job ${ctx.jobId}`,
      uploadedByUserId: ctx.user.userId,
    });
    // The state change wins first: a lost race (customer just signed) must not leave the PDF on the job.
    const row = await replaceSigning(ctx.pool, active.id, {
      jobId: ctx.jobId, originalPhotoId: stored.photoId, originalUrl: stored.url, originalSha256: pdf.sha256,
      filename: file.name.slice(0, 255), pageCount: pdf.pageCount, createdBy: actor,
    }, actor);
    let attached = true;
    try {
      await attachToJob(ctx.jobId, stored.url);
    } catch (error) {
      attached = false;
      console.error('[agreement-signing] replacement stored but not attached to the job', row.id, error);
    }
    await logActionAudit(ctx.user, {
      action: 'UPDATE', module: 'detailing', recordTable: 'fc_detailing_jobs', recordId: ctx.jobId,
      fieldName: attached ? 'photo_urls' : undefined, newValue: stored.url,
      summary: attached ? 'Replaced agreement awaiting signature' : 'Replaced agreement awaiting signature (file not attached to the job)',
    });
    return NextResponse.json({ success: true, data: { id: row.id, status: row.status, url: stored.url } });
  });
}
