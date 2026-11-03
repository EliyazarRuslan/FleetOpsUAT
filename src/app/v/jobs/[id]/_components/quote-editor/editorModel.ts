// Pure model behind the quote editor. Inputs stay strings while typing (so
// "12." or "" never get coerced away); numbers are parsed only to validate,
// price and send. Validation mirrors the server's vendorLineSchema.
import { canVendor } from '@/lib/vendorPortal/quotationState';
import {
  LINE_TYPES, MAX_LINES, priceLines, type LineType, type QuoteTotals, type VendorDraftLine, type VendorLine,
} from '@/lib/vendorPortal/totals';
import type { VendorQuotationDto } from '../../../../_lib/types';

export interface EditorLine {
  /** Client-only identity for keys and focus; never sent. */
  id: string;
  itemType: LineType;
  description: string;
  quantity: string;
  unitPrice: string;
}

export type LineField = 'description' | 'quantity' | 'unitPrice';
export type LineErrors = Partial<Record<LineField, string>>;

export const MAX_DESCRIPTION = 500;
export const MAX_NOTES = 1000;
const MAX_QTY = 99_999;
const MAX_PRICE = 9_999_999.99;
const DECIMAL = /^\d+(\.\d*)?$|^\.\d+$/;

let seq = 0;
const newId = () => `line-${Date.now().toString(36)}-${(seq += 1)}`;

export const blankLine = (itemType: LineType = 'labor'): EditorLine => ({
  id: newId(), itemType, description: '', quantity: '1', unitPrice: '',
});

const isLineType = (v: unknown): v is LineType => (LINE_TYPES as readonly unknown[]).includes(v);
const str = (n: number | null | undefined) => (n == null ? '' : String(n));

/** Draft (if the vendor has one) beats the stored lines; never start empty. */
export function initialLines(q: Pick<VendorQuotationDto, 'lines' | 'draft'>): EditorLine[] {
  const fromDraft = (q.draft ?? []).map((d: VendorDraftLine) => ({
    id: newId(),
    itemType: isLineType(d.itemType) ? d.itemType : 'labor',
    description: d.description ?? '',
    quantity: str(d.quantity),
    unitPrice: str(d.unitPrice),
  }));
  if (fromDraft.length > 0) return fromDraft;
  const fromLines = q.lines.map((l) => ({
    id: newId(),
    itemType: isLineType(l.itemType) ? l.itemType : 'other',
    description: l.description,
    quantity: str(l.quantity),
    unitPrice: str(l.unitPrice),
  }));
  return fromLines.length > 0 ? fromLines : [blankLine()];
}

/** "12.50" → 12.5; "", "1e3", "abc", "1,234" → null. */
export function parseDecimal(raw: string): number | null {
  const s = raw.trim();
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const decimals = (raw: string) => (raw.trim().split('.')[1] ?? '').length;

interface AmountRule {
  label: string;
  max: number;
  /** Quantity must be > 0; a unit price may be 0 (e.g. goodwill labour). */
  positive: boolean;
}

function amountError(raw: string, rule: AmountRule): string | undefined {
  const name = rule.label[0].toUpperCase() + rule.label.slice(1);
  if (raw.trim() === '') return `Enter a ${rule.label}`;
  const n = parseDecimal(raw);
  if (n === null) return `${name} must be a number`;
  if (rule.positive && n <= 0) return `${name} must be more than 0`;
  if (n > rule.max) return `At most ${rule.max.toLocaleString('en-SG')}`;
  if (decimals(raw) > 2) return 'At most 2 decimal places';
  return undefined;
}

export function lineErrors(line: EditorLine): LineErrors {
  const out: LineErrors = {};
  const d = line.description.trim();
  if (d === '') out.description = 'Describe the work or part';
  else if (d.length > MAX_DESCRIPTION) out.description = `At most ${MAX_DESCRIPTION} characters`;
  const q = amountError(line.quantity, { label: 'quantity', max: MAX_QTY, positive: true });
  if (q) out.quantity = q;
  const p = amountError(line.unitPrice, { label: 'unit price', max: MAX_PRICE, positive: false });
  if (p) out.unitPrice = p;
  return out;
}

export const hasErrors = (e: LineErrors) => Object.keys(e).length > 0;

/** Line total for display: 0 until both figures parse. */
export function lineAmount(line: EditorLine): number {
  const q = parseDecimal(line.quantity);
  const p = parseDecimal(line.unitPrice);
  return q === null || p === null ? 0 : priceLines([{ itemType: line.itemType, description: 'x', quantity: q, unitPrice: p }]).subtotal;
}

/** Display totals over VALID lines only (server recomputes on send). */
export function editorTotals(lines: readonly EditorLine[]): QuoteTotals {
  return priceLines(toSubmitLines(lines.filter((l) => !hasErrors(lineErrors(l)))));
}

/** DOM id of the first invalid field, for focusing it. */
export function firstErrorFieldId(lines: readonly EditorLine[]): string | null {
  for (const line of lines) {
    const e = lineErrors(line);
    const field = (['description', 'quantity', 'unitPrice'] as const).find((f) => e[f]);
    if (field) return `${line.id}-${field}`;
  }
  return null;
}

/** Why sending is blocked, or null when the quote can go to review. */
export function sendBlocker(lines: readonly EditorLine[]): string | null {
  if (lines.length === 0) return 'Add a line to send';
  const invalid = lines.filter((l) => hasErrors(lineErrors(l))).length;
  if (invalid === 0) return null;
  return invalid === 1 ? '1 line needs fixing' : `${invalid} lines need fixing`;
}

/** Submit payload; only call when no line has errors. */
export const toSubmitLines = (lines: readonly EditorLine[]): VendorLine[] =>
  lines.map((l) => ({
    itemType: l.itemType,
    description: l.description.trim(),
    quantity: parseDecimal(l.quantity) ?? 0,
    unitPrice: parseDecimal(l.unitPrice) ?? 0,
  }));

/** Draft payload: always valid-shaped (partial figures go as null, text capped). */
export const toDraftLines = (lines: readonly EditorLine[]): VendorDraftLine[] =>
  lines.slice(0, MAX_LINES).map((l) => {
    const q = parseDecimal(l.quantity);
    const p = parseDecimal(l.unitPrice);
    return {
      itemType: l.itemType,
      description: l.description.slice(0, MAX_DESCRIPTION),
      quantity: q !== null && q <= MAX_QTY ? q : null,
      unitPrice: p !== null && p <= MAX_PRICE ? p : null,
    };
  });

export function moveLine(lines: readonly EditorLine[], index: number, delta: -1 | 1): EditorLine[] {
  const to = index + delta;
  if (to < 0 || to >= lines.length) return [...lines];
  const next = [...lines];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export const updateLine = (lines: readonly EditorLine[], id: string, patch: Partial<Omit<EditorLine, 'id'>>) =>
  lines.map((l) => (l.id === id ? { ...l, ...patch } : l));

export type EditMode = 'submit' | 'amend' | 'supplementary';

/** Wording per edit mode (heading, review button, send verb, success toast). */
export const MODE_COPY: Readonly<Record<EditMode, { heading: string; review: string; verb: string; toast: string }>> = {
  submit: { heading: 'Write your quote', review: 'Review & send', verb: 'Send quote', toast: 'Quote sent to Goldbell' },
  amend: { heading: 'Amend your quote', review: 'Review amendment', verb: 'Send amended quote', toast: 'Amended quote sent to Goldbell' },
  supplementary: {
    heading: 'Write an additional quote', review: 'Review additional quote', verb: 'Send additional quote', toast: 'Additional quote sent to Goldbell',
  },
};

/** Placeholder quotation for a brand-new supplementary quote (no server row yet). */
export const NEW_SUPPLEMENTARY: VendorQuotationDto = {
  id: 0, ref: 'New additional quote', kind: 'SUPPLEMENTARY', status: 'AWAITING_VENDOR', statusLabel: 'Not sent', revision: 0,
  subtotal: 0, taxAmount: 0, totalAmount: 0, rejectionReason: null, submittedAt: null, authorisedAt: null,
  estimatedReadyAt: null, lines: [], draft: null,
};

/** Which edit the status allows: submit (fresh/rejected/withdrawn), amend (pending), or none. */
export function editModeFor(status: string): 'submit' | 'amend' | null {
  if (canVendor('SUBMIT', status)) return 'submit';
  if (canVendor('AMEND', status)) return 'amend';
  return null;
}
