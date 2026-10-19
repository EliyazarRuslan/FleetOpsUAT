// Layout model for the three quotation PDFs (spec §7): every string that will
// be printed, decided here — pure and testable — before pdf.ts draws it.
//   VENDOR_COST  internal: vendor unit / total prices, vendor named
//   CUSTOMER     marked-up prices; Goldbell is the issuer, the vendor is not
//                named unless `showVendor` (needs every line priced)
//   NO_PRICES    scope of work only: no money columns, no totals
import { LINE_TYPE_LABELS, type LineType } from '@/lib/vendorPortal/totals';
import { formatStamp } from '@/server/pdf/houseStyle';
import type { StaffQuotation } from './staffQuotation';

export const QUOTATION_PDF_VARIANTS = ['VENDOR_COST', 'CUSTOMER', 'NO_PRICES'] as const;
export type QuotationPdfVariant = (typeof QUOTATION_PDF_VARIANTS)[number];

export const isQuotationPdfVariant = (v: unknown): v is QuotationPdfVariant =>
  typeof v === 'string' && (QUOTATION_PDF_VARIANTS as readonly string[]).includes(v);

/** CUSTOMER was asked for while a line still has no markup factor. */
export class CustomerPricesIncomplete extends Error {
  readonly status = 409;
  constructor() {
    super('Set the markup on every line first');
    this.name = 'CustomerPricesIncomplete';
  }
}

export type ColumnKey = 'no' | 'description' | 'type' | 'qty' | 'unit' | 'total';

export interface LayoutColumn {
  key: ColumnKey;
  label: string;
  /** Fixed width in points; the description column takes what is left. */
  width: number | null;
  align: 'left' | 'right';
}

export type LayoutRow = Readonly<Partial<Record<ColumnKey, string>>>;

export interface LayoutTotal {
  label: string;
  value: string;
  strong: boolean;
}

export interface QuotationLayout {
  variant: QuotationPdfVariant;
  title: string;
  ref: string;
  /** "Revision 2 · 18 Oct 2026, 10:00" (SGT). */
  subline: string;
  /** Cream identity band: vehicle, model, customer, job. */
  identity: string[];
  /** "Issued by …" line; names the vendor only when allowed. */
  issuer: string;
  /** Extra caution line under the issuer (internal copy), or null. */
  notice: string | null;
  columns: LayoutColumn[];
  rows: LayoutRow[];
  totals: LayoutTotal[] | null;
  footerNote: string | null;
  fileStem: string;
}

const TITLES: Readonly<Record<QuotationPdfVariant, string>> = {
  CUSTOMER: 'Repair quotation',
  VENDOR_COST: 'Repair quotation — vendor cost (internal)',
  NO_PRICES: 'Scope of repair work',
};

const money = (n: number): string =>
  n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const qty = (n: number): string => n.toLocaleString('en-SG', { maximumFractionDigits: 2 });

const typeLabel = (t: string): string => LINE_TYPE_LABELS[t.toLowerCase() as LineType] ?? 'Other';

const BASE_COLUMNS: LayoutColumn[] = [
  { key: 'no', label: '#', width: 22, align: 'left' },
  { key: 'description', label: 'Description', width: null, align: 'left' },
  { key: 'type', label: 'Type', width: 58, align: 'left' },
  { key: 'qty', label: 'Qty', width: 44, align: 'right' },
];
const PRICE_COLUMNS: LayoutColumn[] = [
  { key: 'unit', label: 'Unit price', width: 78, align: 'right' },
  { key: 'total', label: 'Amount', width: 84, align: 'right' },
];

/** Safe filename stem: "<ref>-<variant>", only [A-Za-z0-9._-]. */
export function fileStemOf(ref: string, variant: QuotationPdfVariant): string {
  const clean = ref.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 80) || 'quotation';
  return `${clean}-${variant}`;
}

function rowsFor(q: StaffQuotation, variant: QuotationPdfVariant): LayoutRow[] {
  return q.pricing.items.map((it, i) => {
    const base = { no: String(i + 1), description: it.description, type: typeLabel(it.itemType), qty: qty(it.quantity) };
    if (variant === 'NO_PRICES') return base;
    if (variant === 'VENDOR_COST') return { ...base, unit: money(it.unitPrice), total: money(it.totalPrice) };
    return { ...base, unit: money(it.customerUnitPrice ?? 0), total: money(it.customerTotal ?? 0) };
  });
}

function totalsFor(q: StaffQuotation, variant: QuotationPdfVariant): LayoutTotal[] | null {
  if (variant === 'NO_PRICES') return null;
  const t = variant === 'VENDOR_COST' ? q.pricing.vendorTotals : q.pricing.customerTotals;
  if (!t) return null;
  return [
    { label: 'Subtotal', value: money(t.subtotal), strong: false },
    { label: 'GST 9%', value: money(t.taxAmount), strong: false },
    { label: 'Total (SGD)', value: money(t.totalAmount), strong: true },
  ];
}

export function buildQuotationLayout(
  q: StaffQuotation,
  variant: QuotationPdfVariant,
  opts: { showVendor?: boolean } = {},
): QuotationLayout {
  if (variant === 'CUSTOMER' && !q.pricing.customerTotals) throw new CustomerPricesIncomplete();
  const showVendor = variant === 'VENDOR_COST' || opts.showVendor === true;
  const stamp = formatStamp(q.issuedAt);
  const vendor = showVendor && q.vendorName ? q.vendorName : null;
  return {
    variant,
    title: TITLES[variant],
    ref: q.ref,
    subline: [`Revision ${q.revision}`, stamp].filter(Boolean).join(' · '),
    identity: [
      q.plate ? `VEHICLE ${q.plate}` : '',
      q.model ?? '',
      q.customerName ?? '',
      q.jobRef ? `JOB ${q.jobRef}` : '',
    ].filter((s) => s !== ''),
    issuer: vendor ? `Workshop: ${vendor}` : 'Issued by Goldbell Car Rental',
    notice: variant === 'VENDOR_COST' ? 'Internal document — vendor cost prices. Not for the customer.' : null,
    columns: variant === 'NO_PRICES' ? BASE_COLUMNS : [...BASE_COLUMNS, ...PRICE_COLUMNS],
    rows: rowsFor(q, variant),
    totals: totalsFor(q, variant),
    footerNote: variant === 'NO_PRICES' ? null : 'Prices in SGD',
    fileStem: fileStemOf(q.ref, variant),
  };
}
