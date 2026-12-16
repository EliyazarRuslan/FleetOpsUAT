'use client';

import { formatCharge } from '../_lib/formatCharge';
import { formatMarginPercent, type CostComparison } from '@/lib/limousineCostComparison';
import { SUBCON_COST_TEXT, marginTextClass } from '../_lib/statusStyle';

/** "SGD 50.00" in the subcon colour, bracketed. */
function SubconAmount({ cents }: { cents: number | null }) {
  return <span className={`ml-1 tabular-nums ${SUBCON_COST_TEXT}`}>({cents === null ? '—' : formatCharge(cents)})</span>;
}

/** Each charge line as "SGD 60.00 (SGD 50.00)" — the bracket is what the subcon
 *  charges us — then Total, Subcon total, Margin and Margin percentage (margin / Total). */
export default function CostComparisonList({ comparison, subconName }: { comparison: CostComparison; subconName: string }) {
  const { rows, chargeTotalCents, subconTotalCents, marginCents } = comparison;
  return (
    <div className="grid gap-2" data-subcon={subconName}>
      <dl className="grid gap-1 text-xs">
        {rows.map((row) => (
          <div key={row.key} className="flex items-start justify-between gap-3">
            <dt className="min-w-0 whitespace-pre-line text-neutral-700">{row.description}</dt>
            <dd className="shrink-0 text-right tabular-nums text-ink">
              {row.chargeCents === null ? '—' : formatCharge(row.chargeCents)}<SubconAmount cents={row.subconCents} />
            </dd>
          </div>
        ))}
      </dl>
      <dl className="grid gap-1 border-t border-[var(--color-warm-border)] pt-2 text-sm font-semibold">
        <div className="flex justify-between gap-3">
          <dt>Total</dt><dd className="tabular-nums">{formatCharge(chargeTotalCents)}</dd>
        </div>
        <div className={`flex justify-between gap-3 ${SUBCON_COST_TEXT}`}>
          <dt>Subcon total</dt><dd className="tabular-nums">{formatCharge(subconTotalCents)}</dd>
        </div>
        <div className={`flex justify-between gap-3 ${marginTextClass(marginCents)}`}>
          <dt>Margin</dt><dd className="tabular-nums">{formatCharge(marginCents)}</dd>
        </div>
        <div className={`flex justify-between gap-3 ${marginTextClass(marginCents)}`}>
          <dt>Margin percentage</dt><dd className="tabular-nums">{formatMarginPercent(marginCents, chargeTotalCents)}</dd>
        </div>
      </dl>
    </div>
  );
}
