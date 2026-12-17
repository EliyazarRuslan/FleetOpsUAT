'use client';

import { formatCharge } from '../_lib/formatCharge';
import { formatMarginPercent } from '@/lib/limousineCostComparison';
import type { FareResult } from '@/lib/limousineRates';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import type { SubconQuote } from './useNewJobCosts';
import { SUBCON_COST_TEXT, jobStatusClass, marginTextClass } from '../_lib/statusStyle';

/** Farm-Out: what Goldbell charges the customer, what each subcon would charge us
 *  for the same job, and the margin — pick a subcon from here. Highest margin first. */
export default function SubconQuotes({ charges, quotes, selectedId, onSelect, emptyText = 'Add the route and a Vehicle Type to compare subcon prices.' }: {
  charges: FareResult | null;
  /** null — no Vehicle Type yet (or not loaded). */
  quotes: SubconQuote[] | null;
  selectedId: string | null;
  onSelect: (subcon: LimousineSubcon) => void;
  /** Shown while there is nothing to compare yet. */
  emptyText?: string;
}) {
  if (!quotes) return <p className="text-xs text-neutral-500">{emptyText}</p>;
  const chargeCents = charges?.ok ? charges.totalCents : null;
  const marginOf = (quote: SubconQuote) => (chargeCents !== null && quote.cost?.ok ? chargeCents - quote.cost.totalCents : null);
  const ranked = [...quotes].sort((a, b) => (marginOf(b) ?? -Infinity) - (marginOf(a) ?? -Infinity) || a.subcon.name.localeCompare(b.subcon.name));

  return (
    <section aria-labelledby="lj-subcon-quotes-heading" className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="lj-subcon-quotes-heading" className="text-xs font-semibold text-ink">Compare subcons</h4>
        <p className="text-xs text-neutral-700">
          Goldbell charge{' '}
          <span className="font-semibold tabular-nums text-ink">
            {chargeCents !== null ? formatCharge(chargeCents) : charges && !charges.ok ? '—' : '...'}
          </span>
        </p>
      </div>
      {charges && !charges.ok && <p className="text-xs text-[var(--status-warning-fg)]">{charges.error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--color-warm-border)] text-left text-neutral-500">
              <th scope="col" className="py-1.5 pr-2 font-semibold">Subcon</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-semibold">Subcon cost</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-semibold">Margin</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-semibold">Margin percentage</th>
              <th scope="col" className="py-1.5"><span className="sr-only">Select</span></th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((quote) => {
              const margin = marginOf(quote);
              const selected = quote.subcon.id === selectedId;
              return (
                <tr key={quote.subcon.id} className={`border-b border-[var(--color-warm-border)] ${selected ? 'bg-[var(--color-primary-100)]' : ''}`}>
                  <th scope="row" className="py-1.5 pr-2 text-left font-semibold text-ink">
                    {quote.subcon.name}
                  </th>
                  {quote.cost === null ? (
                    <td colSpan={3} className="py-1.5 pr-2 text-right text-neutral-500">Pricing...</td>
                  ) : !quote.cost.ok ? (
                    <td colSpan={3} className="py-1.5 pr-2 text-right text-[var(--status-warning-fg)]">{quote.cost.error}</td>
                  ) : (
                    <>
                      <td className={`py-1.5 pr-2 text-right tabular-nums ${SUBCON_COST_TEXT}`}>{formatCharge(quote.cost.totalCents)}</td>
                      <td className={`py-1.5 pr-2 text-right font-semibold tabular-nums ${marginTextClass(margin)}`}>
                        {margin === null ? '—' : formatCharge(margin)}
                      </td>
                      <td className={`py-1.5 pr-2 text-right font-semibold tabular-nums ${marginTextClass(margin)}`}>
                        {margin === null || chargeCents === null ? '—' : formatMarginPercent(margin, chargeCents)}
                      </td>
                    </>
                  )}
                  <td className="py-1.5 text-right">
                    <button type="button" aria-pressed={selected} disabled={selected}
                      onClick={() => onSelect(quote.subcon)}
                      aria-label={selected ? `${quote.subcon.name} selected` : `Select ${quote.subcon.name}`}
                      className={`interactive touch-hit rounded-md px-2.5 py-1 text-xs font-semibold ${selected ? `border border-[var(--status-info-border)] ${jobStatusClass('FARM_OUT')}` : 'border border-[var(--color-warm-border)] hover:bg-[var(--color-muted-bg)]'}`}>
                      {selected ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
