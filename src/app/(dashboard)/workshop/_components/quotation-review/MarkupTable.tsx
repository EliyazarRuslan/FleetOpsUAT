'use client';

import { useRef } from 'react';
import Button from '@/components/ui/Button';
import { LINE_TYPE_LABELS, type LineType } from '@/lib/vendorPortal/totals';
import { MARKUP_FACTORS, type MarkupFactor } from '@/lib/vendorPortal/markup';
import type { StaffPricingDto } from '@/lib/vendorPortal/staffDto';
import { applyShortcut, markupSummary, money, priceRows, type Factors } from './reviewModel';

interface MarkupTableProps {
  pricing: StaffPricingDto;
  factors: Factors;
  onChange: (next: Factors) => void;
  editable: boolean;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  /** Revision > 1 and some line has no markup: the vendor changed lines since pricing. */
  vendorChanged?: boolean;
  /** Without the pricing permission only vendor prices are shown, read-only. */
  pricingAccess?: boolean;
}

const typeLabel = (t: string) => LINE_TYPE_LABELS[t as LineType] ?? t;

/** Vendor price → customer price per line (×1.3 / ×1.5), customer totals and margin (staff only). */
export default function MarkupTable(props: MarkupTableProps) {
  if (props.pricingAccess === false) return <VendorPricesOnly pricing={props.pricing} />;
  return <CustomerPricing {...props} />;
}

/** Read-only vendor prices for staff without the customer-pricing permission. */
function VendorPricesOnly({ pricing }: { pricing: StaffPricingDto }) {
  return (
    <section aria-labelledby="markup-heading" className="card overflow-hidden">
      <div className="px-5 pb-3 pt-4">
        <h3 id="markup-heading" className="text-base font-semibold text-ink">Vendor prices</h3>
        <p className="mt-1 text-sm text-neutral-500">You don&apos;t have access to customer pricing.</p>
      </div>
      <ul className="divide-y divide-dashed divide-[var(--color-warm-border)] border-t border-[var(--color-warm-border)]">
        {pricing.items.map((i) => (
          <li key={i.id} className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block text-ink">{i.description}</span>
              <span className="text-xs text-neutral-500">{typeLabel(i.itemType)} · {i.quantity} × {money(i.unitPrice)}</span>
            </span>
            <span className="tabular-nums text-neutral-600">{money(i.totalPrice)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-1 border-t-2 border-charcoal bg-[var(--color-muted-bg)] px-5 py-4 text-sm tabular-nums">
        <Row label="Vendor subtotal" value={money(pricing.vendorTotals.subtotal)} />
        <Row label="GST" value={money(pricing.vendorTotals.taxAmount)} />
        <Row label="Vendor total" value={money(pricing.vendorTotals.totalAmount)} strong />
      </dl>
    </section>
  );
}

function CustomerPricing({ pricing, factors, onChange, editable, dirty, saving, onSave, vendorChanged = false }: MarkupTableProps) {
  const rows = priceRows(pricing.items, factors);
  const { customer, margin } = markupSummary(rows, pricing.vendorTotals.subtotal);
  const set = (id: number, f: MarkupFactor) => onChange({ ...factors, [id]: f });

  return (
    <section aria-labelledby="markup-heading" className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3 pt-4">
        <h3 id="markup-heading" className="text-base font-semibold text-ink">Customer pricing</h3>
        {editable && (
          <div className="flex gap-2">
            <Button variant="command" size="sm" onClick={() => onChange(applyShortcut(pricing.items, factors, 'parts'))}>×1.5 all parts</Button>
            <Button variant="command" size="sm" onClick={() => onChange(applyShortcut(pricing.items, factors, 'labour'))}>×1.3 all labour</Button>
          </div>
        )}
      </div>
      {vendorChanged && (
        <p role="status" className="mx-5 mb-3 rounded-md border-l-2 border-[var(--color-warning)] bg-[var(--status-warning-bg)] px-3 py-2 text-sm text-[var(--status-warning-fg)]">
          The vendor changed this quote — set markup on the new or changed lines.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="border-y border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
            <tr>
              <th scope="col" className="label-th px-5 py-2 text-left">Line</th>
              <th scope="col" className="label-th px-2 py-2 text-right">Vendor</th>
              <th scope="col" className="label-th px-2 py-2 text-center">Markup</th>
              <th scope="col" className="label-th px-2 py-2 text-right">Customer unit</th>
              <th scope="col" className="label-th px-5 py-2 text-right">Customer total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dashed divide-[var(--color-warm-border)]">
            {rows.map((r) => (
              <tr key={r.item.id}>
                <td className="px-5 py-2.5 align-middle">
                  <span className="block text-ink">{r.item.description}</span>
                  <span className="text-xs text-neutral-500">{typeLabel(r.item.itemType)} · {r.item.quantity} × {money(r.item.unitPrice)}</span>
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums text-neutral-600">{money(r.item.totalPrice)}</td>
                <td className="px-2 py-2.5 text-center">
                  <FactorToggle label={`Markup for ${r.item.description}`} value={r.factor} disabled={!editable || saving} onChange={(f) => set(r.item.id, f)} />
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums text-ink">{r.customerUnitPrice == null ? '—' : money(r.customerUnitPrice)}</td>
                <td className="px-5 py-2.5 text-right font-semibold tabular-nums text-ink">{r.customerTotal == null ? '—' : money(r.customerTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 border-t-2 border-charcoal bg-[var(--color-muted-bg)] px-5 py-4 sm:grid-cols-2">
        <dl className="space-y-1 text-sm tabular-nums">
          <Row label="Vendor subtotal" value={money(pricing.vendorTotals.subtotal)} />
          <Row label="Customer subtotal" value={customer ? money(customer.subtotal) : 'Set every line'} />
          <Row label="GST" value={customer ? money(customer.taxAmount) : '—'} />
          <Row label="Customer total" value={customer ? money(customer.totalAmount) : '—'} strong />
        </dl>
        <div className="flex flex-col items-start justify-between gap-3 sm:items-end">
          <p className="text-sm text-neutral-600">
            Margin <span className="text-2xs uppercase tracking-label text-neutral-500">(staff only)</span>{' '}
            <span className="font-semibold tabular-nums text-ink">
              {margin ? `${money(margin.amount)}${margin.percent == null ? '' : ` · ${margin.percent}%`}` : '—'}
            </span>
          </p>
          {editable && (
            <Button size="sm" onClick={onSave} disabled={!dirty || saving} loading={saving}>
              Save markup
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'border-t border-charcoal pt-1 font-semibold text-ink' : 'text-neutral-600'}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const fLabel = (f: MarkupFactor) => `×${f}`;

/** ×1.3 / ×1.5 radiogroup with roving tabindex; no default (unset until chosen). */
function FactorToggle({ label, value, disabled, onChange }: { label: string; value: MarkupFactor | null; disabled: boolean; onChange: (f: MarkupFactor) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabbable = value == null ? 0 : MARKUP_FACTORS.indexOf(value);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const to = (i + 1) % MARKUP_FACTORS.length;
    onChange(MARKUP_FACTORS[to]);
    refs.current[to]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-0.5">
      {MARKUP_FACTORS.map((f, i) => (
        <button
          key={f}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === f}
          tabIndex={i === tabbable ? 0 : -1}
          disabled={disabled}
          onClick={() => onChange(f)}
          onKeyDown={(e) => onKey(e, i)}
          className={`interactive h-8 min-w-12 rounded-sm px-2 text-xs font-semibold tabular-nums disabled:cursor-not-allowed disabled:text-disabled-fg ${
            value === f ? 'bg-inverse text-on-inverse disabled:bg-disabled-bg disabled:inset-ring disabled:inset-ring-disabled-fg' : 'text-neutral-600 hover:bg-[var(--color-command-hover-bg)]'
          }`}
        >
          {fLabel(f)}
        </button>
      ))}
    </div>
  );
}
