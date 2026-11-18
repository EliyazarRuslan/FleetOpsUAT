'use client';

import { formatSgd } from '@/lib/limousineCharges';
import type { FareLine, FareResult } from '@/lib/limousineRates';

function Lines({ title, result, empty }: { title: string; result: FareResult | null; empty: string }) {
  return (
    <div className="grid content-start gap-1.5">
      <h4 className="text-xs font-semibold text-charcoal">{title}</h4>
      {result === null ? <p className="text-xs text-neutral-500">{empty}</p>
        : !result.ok ? <p className="text-xs text-[var(--color-warning)]">{result.error}</p>
        : (
          <dl className="grid gap-1 text-xs">
            {result.lines.map((line: FareLine, index) => (
              <div key={`${line.chargeType}-${index}`} className="flex items-start justify-between gap-3">
                <dt className="min-w-0 whitespace-pre-line text-neutral-700">{line.description}</dt>
                <dd className="shrink-0 tabular-nums text-charcoal">{formatSgd(line.cents)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-[var(--color-warm-border)] pt-1 font-semibold">
              <dt>Total</dt><dd className="tabular-nums">{formatSgd(result.totalCents)}</dd>
            </div>
          </dl>
        )}
    </div>
  );
}

/** New Job → Costs: the customer price, and for a Farm-Out job the subcon's
 *  price and our margin. Saved with the job on Create job. */
export default function NewJobCostSummary({ charges, subconCost, farmOut, subconName, className = '' }: {
  charges: FareResult | null;
  subconCost: FareResult | null;
  farmOut: boolean;
  subconName: string | null;
  className?: string;
}) {
  const margin = farmOut && charges?.ok && subconCost?.ok ? charges.totalCents - subconCost.totalCents : null;
  return (
    <section aria-labelledby="lj-new-job-costs-heading" className={`grid content-start gap-3 rounded-lg border border-[var(--color-warm-border)] p-3 ${className}`}>
      <h3 id="lj-new-job-costs-heading" className="text-xs font-semibold text-charcoal">Costs</h3>
      <div className={`grid gap-4 ${farmOut ? 'sm:grid-cols-2' : ''}`}>
        <Lines title="Customer charges" result={charges} empty="Add the account, a route and a Vehicle Type to price the job." />
        {farmOut && (
          <Lines title={subconName ? `Subcon cost — ${subconName}` : 'Subcon cost'} result={subconCost}
            empty={subconName ? 'Add a route and a Vehicle Type to price the subcon cost.' : 'Pick a Sub-Con to price its cost.'} />
        )}
      </div>
      {margin !== null && (
        <p className={`flex justify-between border-t border-[var(--color-warm-border)] pt-2 text-sm font-semibold ${margin < 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}>
          <span>Margin</span><span className="tabular-nums">{formatSgd(margin)}</span>
        </p>
      )}
    </section>
  );
}
