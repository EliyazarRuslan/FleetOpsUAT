'use client';

import { formatSgd } from '@/lib/limousineCharges';
import { formatMarginPercent, type CostComparison } from '@/lib/limousineCostComparison';

/** "S$50.00" in the subcon colour, bracketed. */
function SubconAmount({ cents }: { cents: number | null }) {
  return <span className="limousine-subcon-cost ml-1 tabular-nums">({cents === null ? '—' : formatSgd(cents)})</span>;
}

/** Each charge line as "S$60.00 (S$50.00)" — the bracket is what the subcon
 *  charges us — then Total, Subcon total, Margin and Margin percentage (margin / Total). */
export default function CostComparisonList({ comparison, subconName }: { comparison: CostComparison; subconName: string }) {
  const { rows, chargeTotalCents, subconTotalCents, marginCents } = comparison;
  return (
    <div className="grid gap-2" data-subcon={subconName}>
      <dl className="grid gap-1 text-xs">
        {rows.map((row) => (
          <div key={row.key} className="flex items-start justify-between gap-3">
            <dt className="min-w-0 whitespace-pre-line text-neutral-700">{row.description}</dt>
            <dd className="shrink-0 text-right tabular-nums text-charcoal">
              {row.chargeCents === null ? '—' : formatSgd(row.chargeCents)}<SubconAmount cents={row.subconCents} />
            </dd>
          </div>
        ))}
      </dl>
      <dl className="grid gap-1 border-t border-[var(--color-warm-border)] pt-2 text-sm font-semibold">
        <div className="flex justify-between gap-3">
          <dt>Total</dt><dd className="tabular-nums">{formatSgd(chargeTotalCents)}</dd>
        </div>
        <div className="limousine-subcon-cost flex justify-between gap-3">
          <dt>Subcon total</dt><dd className="tabular-nums">{formatSgd(subconTotalCents)}</dd>
        </div>
        <div className={`flex justify-between gap-3 ${marginCents < 0 ? 'limousine-margin-negative' : 'limousine-margin'}`}>
          <dt>Margin</dt><dd className="tabular-nums">{formatSgd(marginCents)}</dd>
        </div>
        <div className={`flex justify-between gap-3 ${marginCents < 0 ? 'limousine-margin-negative' : 'limousine-margin'}`}>
          <dt>Margin percentage</dt><dd className="tabular-nums">{formatMarginPercent(marginCents, chargeTotalCents)}</dd>
        </div>
      </dl>
    </div>
  );
}
