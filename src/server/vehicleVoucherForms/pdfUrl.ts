import { createHash } from 'node:crypto';
import type { VehicleVoucherForm, VoucherSignature } from '@/lib/vehicleVouchers/types';

/**
 * The one shape of a server-issued voucher PDF url:
 * `/uploads/voucher-forms/<voucher id>/<36 chars of [0-9a-f-]>.pdf` (the name
 * comes from issueFileName). The pdf and send routes read nothing else, so a
 * tampered DB value can't traverse paths or point at another voucher's file.
 */
export const VOUCHER_PDF_URL = /^\/uploads\/voucher-forms\/(\d{1,10})\/([0-9a-f-]{36})\.pdf$/;

/** True when `url` is an issued PDF of voucher `voucherId`. */
export function isIssuedPdfOf(voucherId: number, url: string | null | undefined): url is string {
  const match = url ? VOUCHER_PDF_URL.exec(url) : null;
  return match !== null && Number(match[1]) === voucherId;
}

/**
 * `<uuid-shaped>.pdf` from SHA-256 of the voucher id and, per signature sorted
 * by slot, the slot, its signing time and its image hash (url when unhashed).
 * Same signatures → same name; any added or changed signature → a new one.
 * The final PDF is named apart from an interim one of the same signatures: an
 * exchange form that leaves out its replacement stages becomes final with no
 * new signature, and must not reuse the interim file that printed them pending.
 */
export function issueFileName(
  voucherId: number,
  signatures: readonly VoucherSignature[],
  opts: { final?: boolean; photoKey?: string } = {},
): string {
  const identity = [...signatures]
    .sort((a, b) => (a.slotKey < b.slotKey ? -1 : a.slotKey > b.slotKey ? 1 : 0))
    .map((s) => [s.slotKey, s.signedAt, s.sha256 ?? s.url]);
  const parts = opts.final ? [voucherId, identity, 'final'] : [voucherId, identity];
  const signed = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  // An interim PDF also names the photos it printed (the last 8 hex digits),
  // so a photo added after a stage was signed gets a fresh draft PDF. The
  // leading SIGNATURE_STEM_HEX digits still name the signatures alone — what
  // the signature-only checks below compare. A final PDF is never re-rendered.
  const hex = !opts.final && opts.photoKey ? signed.slice(0, SIGNATURE_STEM_HEX) + opts.photoKey.slice(0, 8) : signed;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}.pdf`;
}

/** Hex digits of an interim name that come from the signatures alone. */
const SIGNATURE_STEM_HEX = 24;
/** Those digits as they sit in the uuid-shaped name (8-4-4-4- then 4). */
const SIGNATURE_STEM_CHARS = 28;

/** The url a PDF issued for exactly these signatures (and no photo key) is stored under. */
export function issuedPdfUrlFor(voucherId: number, signatures: readonly VoucherSignature[]): string {
  return `/uploads/voucher-forms/${voucherId}/${issueFileName(voucherId, signatures)}`;
}

/** True when `url` is an interim PDF issued for exactly these signatures, whatever photos it printed. */
export function isInterimPdfFor(
  voucherId: number,
  signatures: readonly VoucherSignature[],
  url: string | null | undefined,
): boolean {
  if (!isIssuedPdfOf(voucherId, url)) return false;
  const stem = issuedPdfUrlFor(voucherId, signatures).slice(0, -'.pdf'.length - (36 - SIGNATURE_STEM_CHARS));
  return url.startsWith(stem);
}

/**
 * The refusal for a DRAFT whose stored PDF predates its newest signature or
 * the job's latest photos —
 * shared by the send route and the pdf route's `?current=1` (the share path).
 */
export const PDF_OUT_OF_DATE = {
  code: 'PDF_OUT_OF_DATE',
  message: 'This voucher has changed since its PDF was made. Open it again to refresh the PDF, then send.',
} as const;

/** A DRAFT whose stored PDF is not the one issued for the signatures it holds now. */
export function draftPdfIsBehind(form: Pick<VehicleVoucherForm, 'id' | 'status' | 'pdfUrl' | 'signatures'>): boolean {
  return form.status === 'DRAFT' && !isInterimPdfFor(form.id, form.signatures, form.pdfUrl);
}
