import type { NextRequest } from 'next/server';
import { getMailerStatus, MailAttachmentTooLarge, MAX_ATTACHMENT_BYTES } from '@/lib/mailer';
import { readStatementPdf } from '@/server/accidents/statementPdf';
import { checkRecipients, emailCopySchema, emailStatementCopy } from '@/server/accidents/statementEmail';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, jsonBody, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { actorOf } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/email — { to: email[1..3], note? }.
 * Emails the signed PDF to the driver's address on the statement and/or
 * company addresses (ACCIDENT_EMAIL_DOMAINS); anyone else is 400 — the PDF
 * carries full NRICs. 10 per hour; audited (recipients only).
 */
const EMAIL_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  return mobileAccidentRoute(request, 'email', async (user) => {
    const parsed = emailCopySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Give 1–3 valid email addresses and a note under 500 characters', { code: 'INVALID' });
    const view = await loadMobileReport((await params).ref, user);
    if (view.status !== 'SIGNED' || !view.pdfUrl) return fail(409, 'Sign the statement first', { code: 'NOT_SIGNED' });
    const to = checkRecipients(parsed.data.to, view.form.driver?.email);
    const limited = await rateLimited('email', user.id, EMAIL_LIMIT);
    if (limited) return limited;
    if (!getMailerStatus().enabled) return fail(503, 'Email is not set up');

    const pdf = await readStatementPdf(view.pdfUrl);
    if (!pdf) return fail(404, 'PDF file not found on this server');
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) return fail(413, 'The PDF is too large to email');
    const { incidentNo, vehicleNo } = await caseHeader(view.caseId);
    try {
      const result = await emailStatementCopy({
        caseId: view.caseId, ref: incidentNo ?? 'Accident statement', plate: vehicleNo ?? '', pdf, to,
        note: parsed.data.note, actor: actorOf(user),
      });
      return ok({ sentTo: to, accepted: result.accepted, rejected: result.rejected });
    } catch (error) {
      if (error instanceof MailAttachmentTooLarge) return fail(413, 'The PDF is too large to email');
      throw error;
    }
  });
}
