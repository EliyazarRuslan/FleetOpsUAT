import type { NextRequest } from 'next/server';
import { getMailerStatus, MailAttachmentTooLarge, MAX_ATTACHMENT_BYTES } from '@/lib/mailer';
import { recordNricAccess } from '@/server/accidents/reportLifecycle';
import { ensureStatementPdf, maskedStatementPdf, readStatementPdf } from '@/server/accidents/statementPdf';
import { checkRecipients, emailCopySchema, emailStatementCopy, type EmailVariant } from '@/server/accidents/statementEmail';
import type { ReportView } from '@/server/accidents/reports';
import { fail, jsonBody, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';
import { nricGate } from '@/server/accidents/web/nricGate';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * POST /api/accidents/incidents/[id]/statements/[reportId]/email — { to: email[1..3], note?, variant? }.
 *   MASKED (default) — NRICs as S****567A; the driver's address on the statement or an
 *                      ACCIDENT_EMAIL_DOMAINS address.
 *   FULL             — clear NRICs; also needs accidents:reveal-nric (reveal rate budget),
 *                      company domains only, NRIC_REVEAL (PDF_EMAIL_FULL) audited before sending.
 * Needs accidents:email-report; 10 / hour; audited (recipients only).
 */
const EMAIL_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 };

async function pdfFor(variant: EmailVariant, view: ReportView, header: { incidentNo: string; vehicleNo: string }) {
  if (variant === 'MASKED') return maskedStatementPdf(view, header);
  const pdfUrl = view.pdfUrl ?? (await ensureStatementPdf(view.id, header));
  return readStatementPdf({ ...view, pdfUrl });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  return staffAccidentRoute(request, 'statement-email', 'email-report', async (user) => {
    const parsed = emailCopySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Give 1–3 valid email addresses and a note under 500 characters', { code: 'INVALID' });
    const variant = parsed.data.variant ?? 'MASKED';
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    if (view.status !== 'SIGNED') return fail(409, 'Sign the statement first', { code: 'NOT_SIGNED' });
    if (variant === 'FULL') {
      const denied = await nricGate(user);
      if (denied) return denied;
    }
    const to = checkRecipients(parsed.data.to, view.form.driver?.email, { full: variant === 'FULL' });
    const limited = await staffRateLimited('email', user.userId, EMAIL_LIMIT);
    if (limited) return limited;
    if (!getMailerStatus().enabled) return fail(503, 'Email is not set up');

    const pdf = await pdfFor(variant, view, header);
    if (!pdf) return fail(404, 'PDF file not found on this server');
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) return fail(413, 'The PDF is too large to email');
    if (variant === 'FULL') await recordNricAccess(id, 'PDF_EMAIL_FULL', `Full-NRIC PDF emailed to ${to.join(', ')}`, staffActor(user));
    try {
      const result = await emailStatementCopy({
        caseId: id, ref: header.incidentNo, plate: header.vehicleNo, pdf, to, note: parsed.data.note, actor: staffActor(user), variant,
      });
      return ok({ sentTo: to, accepted: result.accepted, rejected: result.rejected });
    } catch (error) {
      if (error instanceof MailAttachmentTooLarge) return fail(413, 'The PDF is too large to email');
      throw error;
    }
  });
}
