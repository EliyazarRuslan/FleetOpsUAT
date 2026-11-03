// Allow-list mappers for everything the vendor API returns. Fields are picked
// explicitly (never spread): markup and customer prices must never reach a
// vendor.
import { vendorStatusLabel } from './quotationState';
import { redactNullable } from './redact';
import { vendorDraftLinesSchema, type VendorDraftLine } from './totals';

export interface VendorLineDto {
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}
export interface VendorQuotationDto {
  id: number;
  ref: string;
  kind: string;
  status: string;
  statusLabel: string;
  revision: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  rejectionReason: string | null;
  submittedAt: string | null;
  authorisedAt: string | null;
  estimatedReadyAt: string | null;
  lines: VendorLineDto[];
  /** The vendor's own autosaved draft lines (quotations.draft_json), or null. */
  draft: VendorDraftLine[] | null;
}

/** Test-time tripwire: no serialised vendor payload may match this. */
export const FORBIDDEN_VENDOR_KEYS =
  /markup|customer_?(unit|total|price)|margin|approved_by|rejected_by|assigned_approver/i;

type Row = Record<string, unknown>;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (v == null ? '' : String(v));
const iso = (v: unknown): string | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export function toVendorLineDto(row: Row): VendorLineDto {
  return {
    itemType: str(row.item_type),
    description: str(row.description),
    quantity: num(row.quantity),
    unitPrice: num(row.unit_price),
    totalPrice: num(row.total_price),
  };
}

/** draft_json → validated draft lines; anything malformed reads as "no draft". */
export function parseDraftJson(raw: unknown): VendorDraftLine[] | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const parsed = vendorDraftLinesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function toVendorQuotationDto(row: Row, lines: Row[]): VendorQuotationDto {
  const status = str(row.status);
  const authorisedAt = iso(row.authorised_at);
  const sorted = [...lines].sort((a, b) => num(a.sort_order) - num(b.sort_order));
  return {
    id: num(row.id),
    ref: str(row.quotation_ref),
    kind: str(row.kind),
    status,
    statusLabel: vendorStatusLabel(status, authorisedAt),
    revision: num(row.revision),
    subtotal: num(row.subtotal),
    taxAmount: num(row.tax_amount),
    totalAmount: num(row.total_amount),
    rejectionReason: redactNullable(row.rejection_reason),
    submittedAt: iso(row.submitted_at),
    authorisedAt,
    estimatedReadyAt: iso(row.estimated_ready_at),
    lines: sorted.map(toVendorLineDto),
    draft: parseDraftJson(row.draft_json),
  };
}
