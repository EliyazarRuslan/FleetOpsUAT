// The settlement email (spec 2026-10-26 §7, §10). Header fields come only
// from zod-validated emails and a CR/LF-stripped subject; the CCE's message is
// plain text in the text part and HTML-escaped in the HTML part. The PDF is
// attached from the private bucket. Mirrors the quotation customer email.
import { sendMail, type SendMailResult } from '@/lib/mailer';
import { TENANT } from '@/lib/tenant';
import { escapeHtml } from '@/server/vendorPortal/notify';

const oneLine = (s: string): string => s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;

export interface SettlementMail {
  ref: string;
  vehicleNumber: string;
  total: number;
}

export function composeSettlementEmail(
  a: SettlementMail, sender: { email: string; fullName?: string }, message?: string,
): { subject: string; text: string; html: string } {
  const subject = oneLine(`${TENANT.tradingName} damage settlement — ${a.vehicleNumber} (${a.ref})`).slice(0, 200);
  const total = `S$${a.total.toFixed(2)}`;
  const note = message?.trim() ?? '';
  const signOff = oneLine(sender.fullName || sender.email);
  const text = [
    'Dear Customer,',
    '',
    `Please find attached the damage settlement statement ${a.ref} for vehicle ${a.vehicleNumber}, totalling ${total} including GST.`,
    'The statement lists each charge with the photos taken at check-out and check-in.',
    ...(note ? ['', note] : []),
    '',
    'If you have any questions, please reply to this email.',
    '',
    'Regards,',
    signOff,
    TENANT.tradingName,
  ].join('\n');
  const html = [
    '<p>Dear Customer,</p>',
    `<p>Please find attached the damage settlement statement <strong>${escapeHtml(a.ref)}</strong> for vehicle ${escapeHtml(a.vehicleNumber)}, totalling <strong>${escapeHtml(total)}</strong> including GST.</p>`,
    '<p>The statement lists each charge with the photos taken at check-out and check-in.</p>',
    ...(note ? [`<p style="white-space:pre-line">${escapeHtml(note)}</p>`] : []),
    '<p>If you have any questions, please reply to this email.</p>',
    `<p>Regards,<br>${escapeHtml(signOff)}<br>${escapeHtml(TENANT.tradingName)}</p>`,
  ].join('\n');
  return { subject, text, html };
}

export function sendSettlementEmail(
  a: SettlementMail, pdf: Buffer, input: { to: string[]; cc: string[]; message?: string }, sender: { email: string; fullName?: string },
): Promise<SendMailResult> {
  return sendMail({
    to: input.to,
    cc: input.cc.length > 0 ? input.cc : undefined,
    replyTo: EMAIL.test(sender.email) ? sender.email : undefined,
    ...composeSettlementEmail(a, sender, input.message),
    attachments: [{ filename: `${a.ref}.pdf`, content: pdf, contentType: 'application/pdf' }],
  });
}
