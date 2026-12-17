import { fmtMoney } from '@/lib/format/number';

/* ----------------------------------------------------------------------------
 * New quotation form — draft lines, totals and the save gate. Pure; no React.
 * Money is worked in whole cents so the preview matches what the API stores.
 * -------------------------------------------------------------------------- */

export const GST_RATE = 0.09;

/** Line types. Codes are what the API stores; labels use British spelling. */
export const ITEM_TYPES = [
  { label: 'Labour', value: 'labor' },
  { label: 'Material', value: 'material' },
  { label: 'Service', value: 'service' },
  { label: 'Other', value: 'other' },
] as const;

export interface DraftLine {
  key: string;
  item_type: string;
  description: string;
  /** Raw input text. */
  quantity: string;
  /** Raw input text, SGD. */
  unitPrice: string;
}

export function blankLine(key: string): DraftLine {
  return { key, item_type: 'labor', description: '', quantity: '1', unitPrice: '' };
}

/** The user has typed into this line (so its problems can be shown). */
export function lineTouched(l: DraftLine): boolean {
  return Boolean(l.description.trim() || l.unitPrice.trim()) || l.quantity !== '1';
}

const num = (raw: string): number => {
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
};

export function lineCents(l: DraftLine): number {
  return Math.round(num(l.quantity) * num(l.unitPrice) * 100);
}

export interface DraftTotals {
  subtotal: number;
  gst: number;
  total: number;
}

export function draftTotals(lines: readonly DraftLine[]): DraftTotals {
  const sub = lines.reduce((sum, l) => sum + lineCents(l), 0);
  const gst = Math.round(sub * GST_RATE);
  return { subtotal: sub / 100, gst: gst / 100, total: (sub + gst) / 100 };
}

/** Why a line can't be saved, or null. A line may never come to $0. */
export function lineIssue(l: DraftLine): string | null {
  if (!l.description.trim()) return 'Add a description';
  if (num(l.quantity) <= 0) return 'Enter a quantity above 0';
  if (num(l.unitPrice) <= 0 || lineCents(l) <= 0) return `Enter a price above ${fmtMoney(0)}`;
  return null;
}

/** Labels for SubmitHint: "Customer", "Line 2"… */
export function quotationMissing(customerName: string, lines: readonly DraftLine[]): string[] {
  const customer = customerName.trim() ? [] : ['Customer'];
  const badLines = lines.flatMap((l, i) => (lineIssue(l) ? [`Line ${i + 1}`] : []));
  return [...customer, ...badLines];
}

export interface ApiItem {
  item_type: string;
  description: string;
  quantity: number;
  unit_price: number;
}

/** POST /api/quotations `items`. */
export function toApiItems(lines: readonly DraftLine[]): ApiItem[] {
  return lines.map((l) => ({ item_type: l.item_type, description: l.description.trim(), quantity: num(l.quantity), unit_price: num(l.unitPrice) }));
}
