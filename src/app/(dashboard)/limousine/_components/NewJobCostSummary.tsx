'use client';

import { formatCharge } from '../_lib/formatCharge';
import { compareCosts } from '@/lib/limousineCostComparison';
import type { FareLine, FareResult } from '@/lib/limousineRates';
import { withOccurrenceKeys } from '../_lib/occurrenceKeys';
import CostComparisonList from './CostComparisonList';

function Lines({ title, result, empty }: { title: string; result: FareResult | null; empty: string }) {
  return (
    <div className="grid content-start gap-1.5">
      <h4 className="text-xs font-semibold text-ink">{title}</h4>
      {result === null ? <p className="text-xs text-neutral-500">{empty}</p>
        : !result.ok ? <p className="text-xs text-[var(--status-warning-fg)]">{result.error}</p>
        : (
          <dl className="grid gap-1 text-xs">
            {withOccurrenceKeys(result.lines, (line: FareLine) => line.chargeType).map(({ item: line, key }) => (
              <div key={key} className="flex items-start justify-between gap-3">
                <dt className="min-w-0 whitespace-pre-line text-neutral-700">{line.description}</dt>
                <dd className="shrink-0 tabular-nums text-ink">{formatCharge(line.cents)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-[var(--color-warm-border)] pt-1 font-semibold">
              <dt>Total</dt><dd className="tabular-nums">{formatCharge(result.totalCents)}</dd>
            </div>
          </dl>
        )}
    </div>
  );
}

/** New Job → Costs: the customer price, and for a Farm-Out job each line's subcon
 *  price in brackets, with Total, Subcon total and Margin. Saved with the job on Create job. */
export default function NewJobCostSummary({ charges, subconCost, farmOut, subconName, className = '', emptyText = 'Add the account, a route and a Vehicle Type to price the job.', subconEmptyText = 'Add a route and a Vehicle Type to price the subcon cost.' }: {
  charges: FareResult | null;
  /** Shown while the job cannot be priced yet / the picked subcon's cost cannot. */
  emptyText?: string;
  subconEmptyText?: string;
  subconCost: FareResult | null;
  farmOut: boolean;
  subconName: string | null;
  className?: string;
}) {
  const compared = farmOut && subconName && charges?.ok && subconCost?.ok
    ? compareCosts(charges.lines, subconCost.lines)
    : null;
  return (
    <section aria-labelledby="lj-new-job-costs-heading" className={`grid content-start gap-3 rounded-lg border border-[var(--color-warm-border)] p-3 ${className}`}>
      <h3 id="lj-new-job-costs-heading" className="text-xs font-semibold text-ink">Costs</h3>
      {compared && subconName ? <CostComparisonList comparison={compared} subconName={subconName} /> : (
        <>
          <Lines title="Customer charges" result={charges} empty={emptyText} />
          {/* Farm-Out without a priced subcon cost yet: say why, under the charges. */}
          {farmOut && charges?.ok !== false && (
            subconCost && !subconCost.ok
              ? <p className="text-xs text-[var(--status-warning-fg)]">Subcon cost: {subconCost.error}</p>
              : <p className="text-xs text-neutral-500">{subconName ? subconEmptyText : 'Pick a Sub-Con to price its cost.'}</p>
          )}
        </>
      )}
    </section>
  );
}
