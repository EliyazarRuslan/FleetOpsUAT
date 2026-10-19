// Pure helpers behind the approver review drawer (meter, KPIs, markup state).
import { customerLine, customerTotals, marginOf, type MarkupFactor } from '@/lib/vendorPortal/markup';
import type { StaffQuotationItemDto } from '@/lib/vendorPortal/staffDto';
import type { ThresholdMeter, VendorStats90d } from './reviewTypes';

const MONEY = new Intl.NumberFormat('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 0 });

export const money = (n: number) => `$${MONEY.format(n)}`;
/** "$1,240" — the meter reads in whole dollars unless cents matter. */
export const moneyShort = (n: number) => (Number.isInteger(n) ? `$${WHOLE.format(n)}` : money(n));

export interface MeterView {
  /** Fill width 0..100. */
  percent: number;
  over: boolean;
  label: string;
  /** Supplementary only: how the basis is built. */
  basisNote: string | null;
}

export function meterView(t: ThresholdMeter): MeterView {
  const percent = t.threshold > 0 ? Math.min(100, Math.round((t.basis / t.threshold) * 100)) : 100;
  return {
    percent,
    over: t.basis > t.threshold,
    label: `${moneyShort(t.basis)} of ${moneyShort(t.threshold)} → ${t.approver} approval`,
    basisNote:
      t.kind === 'SUPPLEMENTARY'
        ? `Cumulative: ${moneyShort(t.approvedSubtotalOnJob)} approved + ${moneyShort(t.thisSubtotal)} this quote`
        : null,
  };
}

export interface KpiView {
  label: string;
  value: string;
}

const hours = (h: number | null) => (h == null ? '—' : `${h.toFixed(1)} h`);

export function vendorKpis(s: VendorStats90d): KpiView[] {
  return [
    { label: 'Quotes (90 d)', value: String(s.quotes) },
    { label: 'Approval rate', value: s.approvalRate == null ? '—' : `${Math.round(s.approvalRate * 100)}%` },
    { label: 'Median to submit', value: hours(s.medianHoursToSubmit) },
    { label: 'Median to ready', value: hours(s.medianHoursToReadyReturn) },
  ];
}

/* ------------------------------- markup ---------------------------------- */

export type Factors = Readonly<Record<number, MarkupFactor | null>>;

export const factorsOf = (items: readonly StaffQuotationItemDto[]): Factors =>
  Object.fromEntries(items.map((i) => [i.id, i.markupFactor]));

export const isDirty = (saved: Factors, current: Factors) =>
  Object.keys(current).some((k) => saved[Number(k)] !== current[Number(k)]);

const PARTS = new Set(['material', 'part']);
const LABOUR = new Set(['labor', 'labour']);

/** "×1.5 all parts" / "×1.3 all labour": per-line values, other lines untouched. */
export function applyShortcut(items: readonly StaffQuotationItemDto[], current: Factors, kind: 'parts' | 'labour'): Factors {
  const types = kind === 'parts' ? PARTS : LABOUR;
  const factor: MarkupFactor = kind === 'parts' ? 1.5 : 1.3;
  const next: Record<number, MarkupFactor | null> = { ...current };
  for (const item of items) if (types.has(item.itemType.toLowerCase())) next[item.id] = factor;
  return next;
}

export interface PricedRow {
  item: StaffQuotationItemDto;
  factor: MarkupFactor | null;
  customerUnitPrice: number | null;
  customerTotal: number | null;
}

export function priceRows(items: readonly StaffQuotationItemDto[], factors: Factors): PricedRow[] {
  return items.map((item) => {
    const factor = factors[item.id] ?? null;
    const c = factor == null ? null : customerLine(item.unitPrice, item.quantity, factor);
    return { item, factor, customerUnitPrice: c?.customerUnitPrice ?? null, customerTotal: c?.customerTotal ?? null };
  });
}

export function markupSummary(rows: readonly PricedRow[], vendorSubtotal: number) {
  const customer = customerTotals(rows);
  return { customer, margin: customer ? marginOf(vendorSubtotal, customer.subtotal) : null };
}

/** PATCH body: every line that has a factor. */
export const markupPayload = (factors: Factors) => ({
  lines: Object.entries(factors)
    .filter(([, f]) => f != null)
    .map(([itemId, factor]) => ({ itemId: Number(itemId), factor: factor as MarkupFactor })),
});

export const MIN_REJECT_REASON = 5;
export const rejectReasonError = (reason: string): string | null =>
  reason.trim().length >= MIN_REJECT_REASON ? null : `Give a reason of at least ${MIN_REJECT_REASON} characters`;
