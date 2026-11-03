// Server-side quotation maths (spec §15 "price tampering"): every figure is
// recomputed from quantity × unit price; client totals are ignored.
import { z } from 'zod';
// GST_RATE is shared with the pure money helpers. Rounding is local: money.ts
// rounds without noise-stripping, which mis-rounds half-cent values.
import { GST_RATE } from '@/server/money';
import { stripControlChars } from '@/lib/text/sanitize';

export { GST_RATE };
/** DB vocabulary of quotation_items.item_type (existing CHECK), stored lowercase. */
export const LINE_TYPES = ['material', 'labor', 'service', 'other'] as const;
export type LineType = (typeof LINE_TYPES)[number];
/** Display labels for the UI / PDFs. */
export const LINE_TYPE_LABELS: Readonly<Record<LineType, string>> = {
  material: 'Part', labor: 'Labour', service: 'Service', other: 'Other',
};
export const MAX_LINES = 50;
/** Largest amount a DECIMAL(12,2) column holds. */
export const MAX_MONEY = 9_999_999_999.99;
export const LINE_TOTAL_TOO_LARGE = 'Line total too large';
export const QUOTE_TOTAL_TOO_LARGE = 'Quote total too large';

const twoDp = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

const money = z
  .number()
  .finite()
  .min(0)
  .max(9_999_999.99)
  .refine(twoDp, 'At most 2 decimal places');

// Moved to @/lib/text/sanitize; re-exported so existing imports keep working.
export { stripControlChars };

export const vendorLineSchema = z.object({
  itemType: z.enum(LINE_TYPES),
  description: z.string().max(500).transform((s) => stripControlChars(s).trim()).pipe(z.string().min(1).max(500)),
  quantity: z.number().finite().positive().max(99_999).refine(twoDp, 'At most 2 decimal places'),
  unitPrice: money,
}).refine((l) => round2(l.quantity * l.unitPrice) <= MAX_MONEY, { message: LINE_TOTAL_TOO_LARGE, path: ['unitPrice'] });
// Subtotal and the GST-inclusive total must both fit DECIMAL(12,2).
export const vendorLinesSchema = z.array(vendorLineSchema).min(1).max(MAX_LINES)
  .refine((ls) => priceLines(ls).totalAmount <= MAX_MONEY, QUOTE_TOTAL_TOO_LARGE);
export type VendorLine = z.infer<typeof vendorLineSchema>;

/** Drafts may be incomplete: every field optional, but bounded. */
export const vendorDraftLineSchema = z.object({
  itemType: z.enum(LINE_TYPES).optional(),
  description: z.string().max(500).transform((s) => stripControlChars(s)).optional(),
  quantity: z.number().finite().min(0).max(99_999).nullable().optional(),
  unitPrice: z.number().finite().min(0).max(9_999_999.99).nullable().optional(),
});
export const vendorDraftLinesSchema = z.array(vendorDraftLineSchema).max(MAX_LINES);
export type VendorDraftLine = z.infer<typeof vendorDraftLineSchema>;

// toPrecision(12) strips binary float noise (3 × 1.005 = 3.0149999999999997)
// before half-up rounding; Number.EPSILON alone is not enough.
export const round2 = (n: number): number => Math.round(Number((n * 100).toPrecision(12))) / 100;

export interface PricedLine extends VendorLine {
  totalPrice: number;
  sortOrder: number;
}
export interface QuoteTotals {
  lines: PricedLine[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
}

export function priceLines(lines: readonly VendorLine[]): QuoteTotals {
  const priced = lines.map((l, i) => ({
    ...l,
    totalPrice: round2(l.quantity * l.unitPrice),
    sortOrder: i + 1,
  }));
  const subtotal = round2(priced.reduce((s, l) => s + l.totalPrice, 0));
  const taxAmount = round2(subtotal * GST_RATE);
  return { lines: priced, subtotal, taxAmount, totalAmount: round2(subtotal + taxAmount) };
}
