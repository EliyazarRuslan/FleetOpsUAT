/**
 * Email the customer the signed rental agreement. Header values come only from
 * zod-validated addresses and a CR/LF-stripped subject; the body carries the
 * plate and nothing else about the customer. The audit logs recipients, never
 * the PDF. Mirrors vehicleVoucherForms/sendCopy.ts.
 */
import { sendMail, type SendMailResult } from '@/lib/mailer';
import type { sql } from '@/lib/db';
import { logAudit } from '@/server/audit';
import { escapeHtml } from '@/server/vendorPortal/notify';
import { recordReplyTo } from '@/server/vehicleVoucherForms/sendCopy';
import { recordSent } from './store';
import type { SigningRow } from './types';

const SUBJECT_MAX = 200;
const oneLine = (s: string): string => s.replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
/** A filename safe in a MIME header on every client. */
const fileSafe = (s: string): string => s.replace(/[^A-Za-z0-9 ._-]+/g, '').trim().slice(0, 60);

export function composeSigningEmail(plate: string | null): { subject: string; text: string; html: string } {
  const vehicle = oneLine(plate ?? '');
  const subject = oneLine(`Goldbell rental agreement${vehicle ? ` — ${vehicle}` : ''}`).slice(0, SUBJECT_MAX);
  const line = `Please find attached your signed rental agreement${vehicle ? ` for ${vehicle}` : ''}.`;
  const text = ['Dear Customer,', '', line, '', 'Regards,', 'Goldbell Car Rental'].join('\n');
  const html = ['<p>Dear Customer,</p>', `<p>${escapeHtml(line)}</p>`, '<p>Regards,<br>Goldbell Car Rental</p>'].join('\n');
  return { subject, text, html };
}

export function signedFilename(plate: string | null): string {
  const safe = fileSafe(plate ?? '');
  return `Rental agreement${safe ? ` ${safe}` : ''}.pdf`;
}

export interface SendSigningCopyInput {
  pool: sql.ConnectionPool;
  row: SigningRow;
  plate: string | null;
  pdf: Buffer;
  to: string[];
  actor: { mobileUserId: string; name: string };
}

export async function sendSigningCopy(input: SendSigningCopyInput): Promise<SendMailResult> {
  const result = await sendMail({
    to: input.to,
    replyTo: recordReplyTo(),
    ...composeSigningEmail(input.plate),
    attachments: [{ filename: signedFilename(input.plate), content: input.pdf, contentType: 'application/pdf' }],
  });
  // The mail is out: a failed record must not turn the send into an error (a retry would send twice).
  await recordSent(input.pool, input.row.id, input.to, input.actor.mobileUserId)
    .catch(error => console.error('[agreement-signing] send record failed', input.row.id, error));
  void logAudit({
    userId: 0,
    userEmail: `mobile:${input.actor.mobileUserId}`,
    userName: input.actor.name,
    action: 'UPDATE',
    module: 'detailing',
    recordTable: 'fc_job_agreement_signings',
    recordId: input.row.id,
    fieldName: 'AGREEMENT_SENT',
    newValue: JSON.stringify({ to: input.to }),
    summary: `AGREEMENT_SENT ${input.row.jobId} to ${input.to.join(', ')}`,
  }).catch(error => console.error('[agreement-signing] audit AGREEMENT_SENT failed', error));
  return result;
}
