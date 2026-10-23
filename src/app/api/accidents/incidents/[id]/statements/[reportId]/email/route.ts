import type { NextRequest } from 'next/server';
import { getMailerStatus, MailAttachmentTooLarge, MAX_ATTACHMENT_BYTES } from '@/lib/mailer';
import { readStatementPdf } from '@/server/accidents/statementPdf';
import { checkRecipients, emailCopySchema, emailStatementCopy } from '@/server/accidents/statementEmail';
import { fail, jsonBody, ok, staffAccidentRoute, staffActor, staffRateLimited } from '@/server/accidents/web/http';
import { loadCaseStatement } from '@/server/accidents/web/statements';

/**
 * POST /api/accidents/incidents/[id]/statements/[reportId]/email — { to: email[1..3], note? }.
 * Same recipient rule as mobile (M2): only the driver's address on the
 * statement or an ACCIDENT_EMAIL_DOMAINS address — the PDF carries full NRICs.
 * Needs accidents:email-report; 10 / hour; audited (recipients only).
 */
const EMAIL_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  return staffAccidentRoute(request, 'statement-email', 'email-report', async (user) => {
    const parsed = emailCopySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Give 1–3 valid email addresses and a note under 500 characters', { code: 'INVALID' });
    const { id, reportId } = await params;
    const { header, view } = await loadCaseStatement(id, reportId);
    if (view.status !== 'SIGNED' || !view.pdfUrl) return fail(409, 'Sign the statement and make its PDF first', { code: 'NOT_SIGNED' });
    const to = checkRecipients(parsed.data.to, view.form.driver?.email);
    const limited = await staffRateLimited('email', user.userId, EMAIL_LIMIT);
    if (limited) return limited;
    if (!getMailerStatus().enabled) return fail(503, 'Email is not set up');

    const pdf = await readStatementPdf(view.pdfUrl);
    if (!pdf) return fail(404, 'PDF file not found on this server');
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) return fail(413, 'The PDF is too large to email');
    try {
      const result = await emailStatementCopy({
        caseId: id, ref: header.incidentNo, plate: header.vehicleNo, pdf, to, note: parsed.data.note, actor: staffActor(user),
      });
      return ok({ sentTo: to, accepted: result.accepted, rejected: result.rejected });
    } catch (error) {
      if (error instanceof MailAttachmentTooLarge) return fail(413, 'The PDF is too large to email');
      throw error;
    }
  });
}
