// Customer markup maths (spec §7, §16 "Markup editor"). The CCE picks ×1.3 or
// ×1.5 per vendor line (no default); the customer price is the vendor unit
// price × factor, rounded to cents, then × quantity. Pure — the server
// recomputes everything from stored quantity × unit price, never trusting a
// client figure. Margin is staff-only and never reaches a vendor DTO.
import { GST_RATE, round2 } from './totals';

export const MARKUP_FACTORS = [1.3, 1.5] as const;
export type MarkupFactor = (typeof MARKUP_FACTORS)[number];

/** Strict whitelist: numbers 1.3 / 1.5 only (rejects 1.4, '1.3', NaN). */
export const isMarkupFactor = (n: unknown): n is MarkupFactor =>
  typeof n === 'number' && MARKUP_FACTORS.some((f) => f === n);

export interface CustomerLine {
  customerUnitPrice: number;
  customerTotal: number;
}

export function customerLine(unitPrice: number, quantity: number, factor: MarkupFactor): CustomerLine {
  const customerUnitPrice = round2(unitPrice * factor);
  return { customerUnitPrice, customerTotal: round2(customerUnitPrice * quantity) };
}

export interface CustomerTotals {
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
}

/** Customer subtotal / GST / total, or null while any line still lacks a factor. */
export function customerTotals(lines: ReadonlyArray<{ customerTotal: number | null }>): CustomerTotals | null {
  if (lines.length === 0 || lines.some((l) => l.customerTotal == null || !Number.isFinite(l.customerTotal))) {
    return null;
  }
  const subtotal = round2(lines.reduce((s, l) => s + (l.customerTotal ?? 0), 0));
  const taxAmount = round2(subtotal * GST_RATE);
  return { subtotal, taxAmount, totalAmount: round2(subtotal + taxAmount) };
}

export interface Margin {
  amount: number;
  /** Markup over vendor cost, 1 dp; null when the vendor subtotal is 0. */
  percent: number | null;
}

export function marginOf(vendorSubtotal: number, customerSubtotal: number): Margin {
  const amount = round2(customerSubtotal - vendorSubtotal);
  const percent = vendorSubtotal === 0
    ? null
    : Math.round(Number(((amount / vendorSubtotal) * 1000).toPrecision(12))) / 10;
  return { amount, percent };
}
