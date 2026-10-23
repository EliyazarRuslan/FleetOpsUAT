'use client';

import type { LegacyExcessLine } from '@/lib/accidents/costs';
import type { CostsDto } from '@/lib/accidents/web/types';
import { fmtMoney } from '@/lib/format/number';
import { totalsRows, type TotalRow } from './costModel';

function TotalsList({ title, rows }: { title: string; rows: TotalRow[] }) {
  return (
    <div className="min-w-0">
      <h4 className="label-th mb-1.5">{title}</h4>
      {rows.length === 0 ? (
        <p className="text-xs text-neutral-500">No lines yet.</p>
      ) : (
        <dl className="space-y-1">
          {rows.map((row) => (
            <div key={row.key} className="flex items-baseline justify-between gap-3 text-sm">
              <dt className="text-neutral-600">{row.label}</dt>
              <dd className="tabular-nums text-charcoal">{fmtMoney(row.amount)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Totals by claim type and by payer, with the grand total. */
export function CostTotals({ totals }: { totals: CostsDto['totals'] }) {
  const rows = totalsRows(totals);
  return (
    <section aria-label="Cost totals" className="card p-4">
      <div className="grid gap-5 sm:grid-cols-2">
        <TotalsList title="By claim type" rows={rows.byClaimType} />
        <TotalsList title="By payer" rows={rows.byPayer} />
      </div>
      <div className="mt-4 flex items-baseline justify-between border-t border-[var(--color-warm-border)] pt-3">
        <span className="text-sm font-semibold text-charcoal">Grand total</span>
        <span className="text-lg font-semibold tabular-nums text-charcoal">{fmtMoney(totals.total, '$0.00')}</span>
      </div>
    </section>
  );
}

/** Pre-module excess columns, read-only, as stored. */
export function LegacyLines({ lines }: { lines: LegacyExcessLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby="legacy-cost-lines" className="space-y-2">
      <h3 id="legacy-cost-lines" className="section-title">Legacy lines</h3>
      <p className="text-xs text-neutral-500">From the old accident sheet. Read only and not counted in the totals.</p>
      <dl className="divide-y divide-[var(--color-warm-border)] rounded-lg border border-[var(--color-warm-border)]">
        {lines.map((line) => (
          <div key={line.column} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
            <dt className="text-neutral-600">{line.label}</dt>
            <dd className="text-right text-charcoal">{line.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
