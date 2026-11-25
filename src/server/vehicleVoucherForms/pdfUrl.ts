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
  opts: { final?: boolean } = {},
): string {
  const identity = [...signatures]
    .sort((a, b) => (a.slotKey < b.slotKey ? -1 : a.slotKey > b.slotKey ? 1 : 0))
    .map((s) => [s.slotKey, s.signedAt, s.sha256 ?? s.url]);
  const parts = opts.final ? [voucherId, identity, 'final'] : [voucherId, identity];
  const hex = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}.pdf`;
}

/** The url a PDF issued for exactly these signatures is stored under. */
export function issuedPdfUrlFor(voucherId: number, signatures: readonly VoucherSignature[]): string {
  return `/uploads/voucher-forms/${voucherId}/${issueFileName(voucherId, signatures)}`;
}

/**
 * The refusal for a DRAFT whose stored PDF predates its newest signature —
 * shared by the send route and the pdf route's `?current=1` (the share path).
 */
export const PDF_OUT_OF_DATE = {
  code: 'PDF_OUT_OF_DATE',
  message: 'This voucher has a newer signature. Open it again to refresh the PDF, then send.',
} as const;

/** A DRAFT whose stored PDF is not the one issued for the signatures it holds now. */
export function draftPdfIsBehind(form: Pick<VehicleVoucherForm, 'id' | 'status' | 'pdfUrl' | 'signatures'>): boolean {
  return form.status === 'DRAFT' && form.pdfUrl !== issuedPdfUrlFor(form.id, form.signatures);
}
