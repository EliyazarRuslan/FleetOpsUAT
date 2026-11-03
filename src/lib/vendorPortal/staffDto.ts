// Staff-only quotation pricing DTO (spec §7, §16): vendor prices + markup +
// customer prices + margin. Never returned from /api/vendor/* — the vendor
// mappers in dto.ts are separate allow-lists.
import { customerTotals, isMarkupFactor, marginOf, type CustomerTotals, type Margin, type MarkupFactor } from './markup';

export interface StaffQuotationItemDto {
  id: number;
  description: string;
  itemType: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  markupFactor: MarkupFactor | null;
  customerUnitPrice: number | null;
  customerTotal: number | null;
}

export interface VendorTotals {
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
}

export interface StaffPricingDto {
  items: StaffQuotationItemDto[];
  vendorTotals: VendorTotals;
  customerTotals: CustomerTotals | null;
  margin: Margin | null;
}

type Row = Record<string, unknown>;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** DECIMAL(4,2) arrives as 1.3 / 1.5 (or a string); anything else reads as unset. */
const factorOf = (v: unknown): MarkupFactor | null => {
  const n = numOrNull(v);
  return n != null && isMarkupFactor(n) ? n : null;
};

/** quotation_items row → staff item (explicit picks, never spread). */
export function toStaffItemDto(row: Row): StaffQuotationItemDto {
  const markupFactor = factorOf(row.markup_factor);
  return {
    id: num(row.id),
    description: row.description == null ? '' : String(row.description),
    itemType: row.item_type == null ? '' : String(row.item_type),
    quantity: num(row.quantity),
    unitPrice: num(row.unit_price),
    totalPrice: num(row.total_price),
    markupFactor,
    // A price without a valid factor is stale/foreign data: show it as unset.
    customerUnitPrice: markupFactor == null ? null : numOrNull(row.customer_unit_price),
    customerTotal: markupFactor == null ? null : numOrNull(row.customer_total),
  };
}

export function toVendorTotals(row: Row): VendorTotals {
  return { subtotal: num(row.subtotal), taxAmount: num(row.tax_amount), totalAmount: num(row.total_amount) };
}

export function buildStaffPricing(items: readonly StaffQuotationItemDto[], vendorTotals: VendorTotals): StaffPricingDto {
  const customer = customerTotals(items);
  return {
    items: [...items],
    vendorTotals,
    customerTotals: customer,
    margin: customer ? marginOf(vendorTotals.subtotal, customer.subtotal) : null,
  };
}
