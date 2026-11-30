// Customer copy of a voucher (spec 2026-10-21 §6.9): compose + send the latest
// issued PDF — final once SIGNED, or the interim PDF of the stages signed so
// far, worded as in progress — record who it went to, audit. Header fields come only from
// zod-validated emails and a CR/LF-stripped subject; the CCR's note is plain
// text in the text part and HTML-escaped in the HTML part. No prices and no
// customer data beyond the plate and voucher number. Audit logs recipients,
// never the PDF.
import { getPool, getReadPool, sql } from '@/lib/db';
import { sendMail, type SendMailResult } from '@/lib/mailer';
import { logAudit } from '@/server/audit';
import { escapeHtml } from '@/server/vendorPortal/notify';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { stageLabel } from '@/lib/vehicleVouchers/stages';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';

export type RecordKind = 'handover' | 'return' | 'exchange' | 'service breakdown' | 'check';

/** Server-issued PDF url shape — one definition, in pdfUrl.ts. */
export { VOUCHER_PDF_URL } from './pdfUrl';

const SUBJECT_MAX = 200;
/** An interim copy's second line — it never reads as the complete record. */
const IN_PROGRESS = 'This voucher is still in progress and is not complete yet.';

const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;

const oneLine = (s: string): string => s.replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

/** Keep line breaks in the note, drop every other control character. */
const cleanNote = (s: string): string =>
  s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();

/**
 * What the record is: a rental voucher is a handover until its close leg is
 * signed (then a return); SWOP is an exchange; the Service Breakdown Form is
 * a service breakdown record; checklists and undertakings are checks.
 */
export function recordKindFor(template: VoucherTemplate, form: Pick<VehicleVoucherForm, 'signatures'>): RecordKind {
  if (template.category === 'RENTAL') {
    const closeSlots = new Set(template.sections.find((s) => s.key === 'close')?.signatures.map((s) => s.key) ?? []);
    return form.signatures.some((s) => closeSlots.has(s.slotKey)) ? 'return' : 'handover';
  }
  if (template.category === 'EXCHANGE') return 'exchange';
  return template.category === 'BREAKDOWN' ? 'service breakdown' : 'check';
}

/** "A", "A and B", "A, B and C". */
function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

type EmailForm = Pick<VehicleVoucherForm, 'voucherNo' | 'vehicleNumber' | 'signatures' | 'status'>;

/**
 * Labels of the signed stages of an interim copy — any voucher not SIGNED (its
 * attached PDF is not the final one). Null for a SIGNED voucher: the final
 * copy, today's wording unchanged.
 */
function signedSoFar(template: VoucherTemplate, form: EmailForm): string[] | null {
  if (form.status === 'SIGNED') return null;
  const signed = new Set(completedSignatureSections(template, form.signatures));
  return template.sections.filter((s) => signed.has(s.key)).map((s) => oneLine(stageLabel(template, s)));
}

/** ", as signed so far: A and B" — empty when no stage is signed. */
const soFar = (signed: readonly string[]): string =>
  signed.length > 0 ? `, as signed so far: ${joinLabels(signed)}` : '';

/** "<base> — <stages> signed (voucher in progress)", counting the stages when naming them would not fit. */
function interimSubject(base: string, signed: readonly string[]): string {
  if (signed.length === 0) return `${base.slice(0, SUBJECT_MAX - 24)} (voucher in progress)`;
  const suffix = 'signed (voucher in progress)';
  const named = `${base} — ${joinLabels(signed)} ${suffix}`;
  if (named.length <= SUBJECT_MAX) return named;
  const noun = signed.length === 1 ? 'stage' : 'stages';
  return `${base.slice(0, SUBJECT_MAX - suffix.length - 16)} — ${signed.length} ${noun} ${suffix}`;
}

export function composeVoucherEmail(
  form: EmailForm,
  template: VoucherTemplate,
  note?: string,
): { subject: string; text: string; html: string } {
  const kind = recordKindFor(template, form);
  const plate = oneLine(form.vehicleNumber ?? '') || oneLine(form.voucherNo);
  const base = oneLine(`Goldbell vehicle ${kind} record — ${plate}`);
  const signed = signedSoFar(template, form);
  const subject = signed ? interimSubject(base, signed) : base.slice(0, SUBJECT_MAX);
  const ref = oneLine(form.voucherNo);
  const body = cleanNote(note ?? '');
  // An interim copy says what is signed so far and that the voucher is not complete.
  const intro = signed
    ? {
        text: [
          `Please find attached the vehicle ${kind} record ${ref} for ${plate}${soFar(signed)}.`,
          IN_PROGRESS,
        ],
        html: [
          `<p>Please find attached the vehicle ${kind} record <strong>${escapeHtml(ref)}</strong> for ${escapeHtml(plate)}${escapeHtml(soFar(signed))}.</p>`,
          `<p>${IN_PROGRESS}</p>`,
        ],
      }
    : {
        text: [`Please find attached the vehicle ${kind} record ${ref} for ${plate}.`],
        html: [`<p>Please find attached the vehicle ${kind} record <strong>${escapeHtml(ref)}</strong> for ${escapeHtml(plate)}.</p>`],
      };
  const text = [
    'Dear Customer,',
    '',
    ...intro.text,
    ...(body ? ['', body] : []),
    '',
    'Regards,',
    'Goldbell Car Rental',
  ].join('\n');
  const html = [
    '<p>Dear Customer,</p>',
    ...intro.html,
    ...(body ? [`<p style="white-space:pre-line">${escapeHtml(body)}</p>`] : []),
    '<p>Regards,<br>Goldbell Car Rental</p>',
  ].join('\n');
  return { subject, text, html };
}

/** Optional ops mailbox customers reply to; ignored unless it is one plain address. */
export function recordReplyTo(): string | undefined {
  const v = (process.env.VEHICLE_RECORD_REPLY_TO ?? '').trim();
  return v && EMAIL.test(v) ? v : undefined;
}

export interface SendCopyInput {
  form: VehicleVoucherForm;
  template: VoucherTemplate;
  pdf: Buffer;
  to: string[];
  note?: string;
  actor: { mobileUserId: string; name: string };
}

export async function sendVoucherCopy(input: SendCopyInput): Promise<SendMailResult> {
  const mail = composeVoucherEmail(input.form, input.template, input.note);
  const result = await sendMail({
    to: input.to,
    replyTo: recordReplyTo(),
    ...mail,
    attachments: [{ filename: `${input.form.voucherNo}.pdf`, content: input.pdf, contentType: 'application/pdf' }],
  });
  // The mail is out; a failed stamp must not turn the send into an error (retry would re-send).
  await recordSent(input.form.id, input.to).catch((e) => console.error('[voucher-forms] send stamp failed:', e));
  void logAudit({
    userId: 0,
    userEmail: `mobile:${input.actor.mobileUserId}`,
    userName: input.actor.name,
    action: 'UPDATE',
    module: 'vehicle-vouchers',
    recordTable: 'fc_vehicle_voucher_forms',
    recordId: String(input.form.id),
    fieldName: 'VOUCHER_SENT',
    newValue: JSON.stringify({ to: input.to }),
    summary: `VOUCHER_SENT ${input.form.voucherNo} to ${input.to.join(', ')}`,
  }).catch((e) => console.error('[voucher-forms] audit VOUCHER_SENT failed:', e));
  return result;
}

/**
 * Stamp customer_email / sent_at / sent_to. The columns come with the vehicle
 * condition migration; before it runs the mail still goes out and only the
 * stamp is skipped (logged).
 */
async function recordSent(voucherId: number, to: readonly string[]): Promise<void> {
  if (!(await hasVehicleConditionSchema(await getReadPool()))) {
    console.error('[voucher-forms] send stamp skipped: vehicle condition schema missing');
    return;
  }
  const pool = await getPool();
  await pool
    .request()
    .input('id', sql.Int, voucherId)
    .input('email', sql.NVarChar(255), to[0].slice(0, 255))
    .input('sent_to', sql.NVarChar(800), to.join(', ').slice(0, 800))
    .query(`UPDATE fc_vehicle_voucher_forms
            SET customer_email = @email, sent_at = GETDATE(), sent_to = @sent_to, updated_at = GETDATE()
            WHERE id = @id`);
}
