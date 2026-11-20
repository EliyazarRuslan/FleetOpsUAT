/**
 * The details strip under the continuation header of a voucher PDF (spec
 * 2026-11-16 §2 / §7): every page after the first names the voucher's hirer /
 * company, agreement and vehicle, so a signature page read on its own still
 * says whose it is. Pure — pdf.ts draws it.
 */
import type { PDFFont } from 'pdf-lib';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { safeLine } from '@/server/pdf/houseStyle';

const SEPARATOR = ' · ';
const ELLIPSIS = '...';

/** `Label: value · Label: value` from the slot-less sections' filled answers, in template order ('' when none). */
export function detailsStripText(template: VoucherTemplate, data: VoucherFormData): string {
  return template.sections
    .filter((section) => section.signatures.length === 0)
    .flatMap((section) =>
      section.fields.flatMap((field) => {
        const value = data[voucherFieldValueKey(section.key, field.key)];
        if (!isAnswered(value)) return [];
        return [`${field.label}: ${String(value === true ? 'Yes' : value).trim()}`];
      }),
    )
    .join(SEPARATOR);
}

/** `text` made font-safe and cut with an ellipsis so it fits `width` at `size`. */
export function fitToWidth(text: string, font: PDFFont, size: number, width: number): string {
  const safe = safeLine(text);
  if (font.widthOfTextAtSize(safe, size) <= width) return safe;
  let cut = safe;
  while (cut.length > 0 && font.widthOfTextAtSize(`${cut}${ELLIPSIS}`, size) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}${ELLIPSIS}`;
}
