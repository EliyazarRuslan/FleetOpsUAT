// Customer quotation email (plan Task 4.6): composes and sends the CUSTOMER /
// NO_PRICES PDF. Header fields come only from zod-validated emails and a
// CR/LF-stripped subject; the staff message is plain text in the text part
// and HTML-escaped in the HTML part. Audit logs recipients, never the PDF.
import { sendMail, type SendMailResult } from '@/lib/mailer';
import { logActionAudit } from '@/server/audit';
import type { AuthUser } from '@/types/auth';
import { escapeHtml } from './notify';
import { loadQuotationDocument } from './quotationDocument';
import type { StaffQuotation } from './staffQuotation';

export type CustomerEmailVariant = 'CUSTOMER' | 'NO_PRICES';

export interface CustomerEmailInput {
  to: string[];
  cc?: string[];
  message?: string;
  variant: CustomerEmailVariant;
}

const oneLine = (s: string): string => s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

export function composeCustomerEmail(
  q: Pick<StaffQuotation, 'ref' | 'plate' | 'model'>,
  variant: CustomerEmailVariant,
  sender: Pick<AuthUser, 'email' | 'fullName'>,
  message?: string,
): { subject: string; text: string; html: string } {
  const what = q.plate ?? q.ref;
  const subject = oneLine(`Goldbell repair quotation — ${what}`).slice(0, 200);
  const doc = variant === 'CUSTOMER' ? 'repair quotation' : 'scope of repair work';
  const vehicle = [q.plate, q.model].filter(Boolean).join(' ');
  const note = message?.trim() ?? '';
  const signOff = oneLine(sender.fullName || sender.email);
  const text = [
    'Dear Customer,',
    '',
    `Please find attached the ${doc} ${q.ref}${vehicle ? ` for ${vehicle}` : ''}.`,
    ...(note ? ['', note] : []),
    '',
    'Regards,',
    signOff,
    'Goldbell Car Rental',
  ].join('\n');
  const html = [
    '<p>Dear Customer,</p>',
    `<p>Please find attached the ${doc} <strong>${escapeHtml(q.ref)}</strong>${vehicle ? ` for ${escapeHtml(vehicle)}` : ''}.</p>`,
    ...(note ? [`<p style="white-space:pre-line">${escapeHtml(note)}</p>`] : []),
    `<p>Regards,<br>${escapeHtml(signOff)}<br>Goldbell Car Rental</p>`,
  ].join('\n');
  return { subject, text, html };
}

const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;

export async function sendCustomerQuotation(
  user: AuthUser,
  quotationId: number,
  input: CustomerEmailInput,
): Promise<SendMailResult> {
  const doc = await loadQuotationDocument(quotationId, input.variant);
  const mail = composeCustomerEmail(doc.quotation, input.variant, user, input.message);
  const result = await sendMail({
    to: input.to,
    cc: input.cc && input.cc.length > 0 ? input.cc : undefined,
    replyTo: EMAIL.test(user.email) ? user.email : undefined,
    ...mail,
    attachments: [{ filename: doc.filename, content: doc.bytes, contentType: 'application/pdf' }],
  });
  await logActionAudit(user, {
    action: 'UPDATE',
    module: 'workshop',
    recordTable: 'quotations',
    recordId: String(quotationId),
    fieldName: 'QUOTATION_SENT',
    newValue: JSON.stringify({ variant: input.variant, to: input.to, cc: input.cc ?? [] }),
    summary: `Sent ${doc.quotation.ref} (${input.variant}) to ${input.to.join(', ')}`,
  }).catch((e) => console.error('[vendor-portal] quotation send audit failed:', e));
  return result;
}
