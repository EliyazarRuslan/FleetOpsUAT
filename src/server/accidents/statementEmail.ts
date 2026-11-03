// Email a copy of a signed statement (spec 2026-10-23 §4 success screen, §3.6).
// Two copies: MASKED (NRICs as S****567A) may go to the driver's own address
// on the statement or an approved company domain (ACCIDENT_EMAIL_DOMAINS,
// default goldbellcorp.com); FULL (clear NRICs, staff with email-report AND
// reveal-nric only) goes to company domains only — never the driver. Header
// fields come only from validated addresses and CR/LF-stripped text; every
// send is an audited REPORT event naming the recipients (never the attachment).
import { z } from 'zod';
import { sendMail, type SendMailResult } from '@/lib/mailer';
import { escapeHtml } from '@/server/vendorPortal/notify';
import { AccidentError } from './errors';
import { recordEvent } from './events';
import { inAccidentTransaction, type Actor } from './txn';

export const emailCopySchema = z.strictObject({
  to: z.array(z.email().max(254)).min(1).max(3),
  note: z.string().max(500).optional(),
  /** Which copy to send; MASKED unless the sender may and asks for FULL. */
  variant: z.enum(['MASKED', 'FULL']).optional(),
});

export type EmailVariant = 'MASKED' | 'FULL';

const DEFAULT_DOMAINS = 'goldbellcorp.com';
const oneLine = (v: string): string => v.replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
const cleanNote = (v: string): string => v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();

export function approvedDomains(): string[] {
  return (process.env.ACCIDENT_EMAIL_DOMAINS ?? DEFAULT_DOMAINS).split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
}

/**
 * Lower-cased, de-duplicated recipients — or INVALID naming the first one not
 * allowed. A FULL (clear-NRIC) copy may only go to company domains.
 */
export function checkRecipients(
  to: readonly string[], driverEmail: string | undefined, opts: { full?: boolean; domains?: string[] } = {},
): string[] {
  const domains = new Set(opts.domains ?? approvedDomains());
  const driver = opts.full ? '' : (driverEmail ?? '').trim().toLowerCase();
  const list = [...new Set(to.map((e) => e.trim().toLowerCase()))];
  const bad = list.find((e) => e !== driver && !domains.has(e.split('@')[1] ?? ''));
  if (bad && opts.full) {
    throw new AccidentError('INVALID', `${bad} cannot receive the copy with full NRICs — send it to a company address`);
  }
  if (bad) {
    throw new AccidentError('INVALID', `${bad} cannot receive this statement — send it to the driver's email on the form or a company address`);
  }
  return list;
}

const WARNING: Record<EmailVariant, string> = {
  FULL: 'It contains personal data (including NRIC numbers) protected under the PDPA. Do not forward it beyond the people handling this claim.',
  MASKED: 'It contains personal data protected under the PDPA; NRIC numbers are masked. Do not forward it beyond the people handling this claim.',
};

export function composeStatementEmail(ref: string, plate: string, note?: string, variant: EmailVariant = 'MASKED') {
  const r = oneLine(ref);
  const p = oneLine(plate);
  const body = cleanNote(note ?? '');
  const subject = oneLine(`Goldbell accident statement ${r} — ${p}`).slice(0, 200);
  const warning = WARNING[variant];
  const text = ['Hello,', '', `Attached is the signed accident statement ${r} for ${p}.`, warning, ...(body ? ['', body] : []), '', 'Regards,', 'Goldbell Car Rental'].join('\n');
  const html = [
    '<p>Hello,</p>',
    `<p>Attached is the signed accident statement <strong>${escapeHtml(r)}</strong> for ${escapeHtml(p)}.</p>`,
    `<p>${escapeHtml(warning)}</p>`,
    ...(body ? [`<p style="white-space:pre-line">${escapeHtml(body)}</p>`] : []),
    '<p>Regards,<br>Goldbell Car Rental</p>',
  ].join('\n');
  return { subject, text, html };
}

export interface EmailCopyInput {
  caseId: string;
  ref: string;
  plate: string;
  pdf: Buffer;
  to: string[];
  note?: string;
  actor: Actor;
  variant: EmailVariant;
}

export async function emailStatementCopy(input: EmailCopyInput): Promise<SendMailResult> {
  const mail = composeStatementEmail(input.ref, input.plate, input.note, input.variant);
  const result = await sendMail({
    to: input.to, ...mail,
    attachments: [{ filename: `${oneLine(input.ref).replace(/[^A-Za-z0-9-]/g, '') || 'statement'}.pdf`, content: input.pdf, contentType: 'application/pdf' }],
  });
  // The mail is out; a failed audit row must not turn the send into an error (a retry would re-send).
  await inAccidentTransaction(
    (exec) => recordEvent(exec, input.caseId, { kind: 'REPORT', from: 'SIGNED', to: 'EMAILED', note: `Emailed${input.variant === 'FULL' ? ' (full NRIC)' : ' (NRICs masked)'} to ${input.to.join(', ')}` }, input.actor),
    'emailStatementCopy',
  ).catch((e) => console.error('[accidents] email audit failed:', e));
  return result;
}
