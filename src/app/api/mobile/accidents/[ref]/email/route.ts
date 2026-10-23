import type { NextRequest } from 'next/server';
import { getMailerStatus, MailAttachmentTooLarge, MAX_ATTACHMENT_BYTES } from '@/lib/mailer';
import { maskedStatementPdf } from '@/server/accidents/statementPdf';
import { checkRecipients, emailCopySchema, emailStatementCopy } from '@/server/accidents/statementEmail';
import { loadMobileReport } from '@/server/accidents/mobile/access';
import { fail, jsonBody, mobileAccidentRoute, ok, rateLimited } from '@/server/accidents/mobile/http';
import { caseHeader } from '@/server/accidents/mobile/reads';
import { actorOf } from '@/server/accidents/mobile/routeParts';

/**
 * POST /api/mobile/accidents/[ref]/email — { to: email[1..3], note? }.
 * Emails the MASKED PDF (NRICs as S****567A) to the driver's address on the
 * statement and/or company addresses (ACCIDENT_EMAIL_DOMAINS); anyone else is
 * 400. A full-NRIC copy (`variant: 'FULL'`) is office-only: 403 here.
 * 10 per hour; audited (recipients only).
 */
const EMAIL_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  return mobileAccidentRoute(request, 'email', async (user) => {
    const parsed = emailCopySchema.safeParse(await jsonBody(request));
    if (!parsed.success) return fail(400, 'Give 1–3 valid email addresses and a note under 500 characters', { code: 'INVALID' });
    if (parsed.data.variant === 'FULL') return fail(403, 'The copy with full NRICs is sent by the office', { code: 'NRIC_DENIED' });
    const view = await loadMobileReport((await params).ref, user);
    if (view.status !== 'SIGNED') return fail(409, 'Sign the statement first', { code: 'NOT_SIGNED' });
    const to = checkRecipients(parsed.data.to, view.form.driver?.email);
    const limited = await rateLimited('email', user.id, EMAIL_LIMIT);
    if (limited) return limited;
    if (!getMailerStatus().enabled) return fail(503, 'Email is not set up');

    const header = await caseHeader(view.caseId);
    const pdf = await maskedStatementPdf(view, header);
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) return fail(413, 'The PDF is too large to email');
    const { incidentNo, vehicleNo } = header;
    try {
      const result = await emailStatementCopy({
        caseId: view.caseId, ref: incidentNo ?? 'Accident statement', plate: vehicleNo ?? '', pdf, to,
        note: parsed.data.note, actor: actorOf(user), variant: 'MASKED',
      });
      return ok({ sentTo: to, accepted: result.accepted, rejected: result.rejected });
    } catch (error) {
      if (error instanceof MailAttachmentTooLarge) return fail(413, 'The PDF is too large to email');
      throw error;
    }
  }, 'report-create');
}
