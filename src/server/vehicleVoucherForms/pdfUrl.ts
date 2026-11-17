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
