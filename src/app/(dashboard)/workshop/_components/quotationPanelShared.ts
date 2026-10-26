/* ----------------------------------------------------------------------------
 * QuotationPanel — shared types, formatters and fetch helpers used by the
 * panel, the new-quotation form and the quotation card.
 * -------------------------------------------------------------------------- */

export interface QuotationItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Quotation {
  id: number;
  quotationRef: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  /** Vendor-portal revision on screen; null on a DB without that schema. */
  revision?: number | null;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  rejectionReason: string | null;
  rejectedBy: number | null;
  assignedApprover: number | null;
  approvedAt: string | null;
  createdAt: string;
  notes: string | null;
  items: QuotationItem[];
}

export interface Approver {
  id: number;
  userId: number;
  name: string;
  email: string;
}

// Type alias (not interface) so it satisfies postJson's Record<string, unknown>.
export type NewQuotationPayload = {
  items: { description: string; quantity: number; unitPrice: number }[];
  notes?: string;
  approverId?: number;
};

export const GST_RATE = 0.09;

export const fmtMoney = (n: number) =>
  `$${n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export { fmtDate } from '@/lib/format/date';

/** Throw a typed error carrying the HTTP status so callers can detect 403. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function postJson(url: string, body?: Record<string, unknown>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new ApiError(payload?.error ?? `Request failed (${res.status})`, res.status);
  }
  return res.json();
}

/* --------------------------------- form ---------------------------------- */

export interface DraftItem {
  key: number;
  description: string;
  quantity: string;
  unitPrice: string;
}

// Integer-cents money math — mirrors the server so the preview always equals
// the persisted result.
export const lineTotalCents = (it: DraftItem) =>
  Math.round((parseFloat(it.quantity) || 0) * (parseFloat(it.unitPrice) || 0) * 100);

export const lineTotal = (it: DraftItem) => lineTotalCents(it) / 100;

export const draftInputCls =
  'h-8 w-full min-w-0 rounded-md border border-neutral-200 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1';

export const BLANK_ITEM = { description: '', quantity: '1', unitPrice: '' };

export function isBlankItem(it: DraftItem): boolean {
  return !it.description.trim() && it.quantity === BLANK_ITEM.quantity && !it.unitPrice.trim();
}

/** Why Submit is disabled, or '' when every line is complete. */
export function quotationLinesHint(items: readonly DraftItem[]): string {
  if (items.some((it) => !it.description.trim())) return 'Each line needs a description.';
  if (items.some((it) => lineTotalCents(it) <= 0)) return 'Each line needs a quantity and a price above $0.';
  return '';
}
