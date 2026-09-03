'use client';

import { Donut, BarList, statusColor } from '@/components/charts';
import { formatCurrency } from '@/lib/utils';
import type { ManagementPayload } from '@/server/dashboards/types';
import Panel from './Panel';
import SectionHeader from './SectionHeader';
import { statusSummary } from './management.helpers';

/* ----------------------------------------------------------------------------
 * ManagementDashboard — render sections + loading / error states.
 * -------------------------------------------------------------------------- */

// Cost-band swatches — semantic, not decorative: charges (charcoal, the bulk),
// tow (warning, recovery spend), workshop (danger, repair spend). These land in
// inline `style` for the swatch dots and scaled bars, so they read the tokens.
const COST_BANDS = [
  { key: 'charges', label: 'Customer Charges', color: 'var(--color-charcoal)' },
  { key: 'tow', label: 'Tow Cost', color: 'var(--color-warning)' },
  { key: 'workshop', label: 'Workshop', color: 'var(--color-danger)' },
] as const;

/** Skeleton that traces the real bento shape. */
export function ManagementSkeleton() {
  return (
    <div className="space-y-8 animate-fade-in" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading management dashboard…</span>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[104px] animate-pulse rounded-xl border border-neutral-200 bg-neutral-100/70" aria-hidden />
        ))}
      </div>
      <div className="h-[260px] animate-pulse rounded-xl border border-neutral-200 bg-neutral-100/70" aria-hidden />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-[240px] animate-pulse rounded-xl border border-neutral-200 bg-neutral-100/70" aria-hidden />
        <div className="h-[240px] animate-pulse rounded-xl border border-neutral-200 bg-neutral-100/70" aria-hidden />
      </div>
    </div>
  );
}

/** Inline, non-destructive, retryable error. */
export function ManagementError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-red-100 bg-red-50/60 p-8 text-center">
      <p className="text-sm font-semibold text-red-700">Couldn&apos;t load the management dashboard</p>
      <p className="mt-1 text-xs text-red-600/80">
        {error instanceof Error ? error.message : 'The dashboard service returned an error.'}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
      >
        Retry
      </button>
    </div>
  );
}

/* ── Posture donuts — fleet + jobs side by side ── */
export function PostureSection({
  vehicleStatus,
  jobStatus,
}: {
  vehicleStatus: ManagementPayload['vehicleStatus'];
  jobStatus: ManagementPayload['jobStatus'];
}) {
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Posture" title="Fleet & Job Status" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Vehicle status" hint="current fleet posture">
          <div role="img" aria-label={statusSummary('Vehicle status', vehicleStatus)}>
            <Donut items={vehicleStatus} colorFn={statusColor} centerLabel="VEHICLES" />
          </div>
        </Panel>
        <Panel title="Job status" hint="in selected window">
          <div role="img" aria-label={statusSummary('Job status', jobStatus)}>
            <Donut items={jobStatus} colorFn={statusColor} centerLabel="JOBS" />
          </div>
        </Panel>
      </div>
    </section>
  );
}

/* ── Financial band — billable value + cost composition ── */
export function FinancialSection({
  billsValue,
  billsOutstanding,
  cost,
}: {
  billsValue: ManagementPayload['billsValue'];
  billsOutstanding: number;
  cost: ManagementPayload['cost'];
}) {
  const maxCostBand = Math.max(cost.charges, cost.tow, cost.workshop, 1);
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Financials" title="Billable Value & Cost" />
      <div className="grid gap-4 lg:grid-cols-5">
        {/* Bills by status — wider, the primary financial story */}
        <Panel title="Billable value by status" hint={`${formatCurrency(billsOutstanding)} outstanding`} className="lg:col-span-3">
          {billsValue.length > 0 ? (
            <BarList items={billsValue} valueFormat={formatCurrency} colorFn={statusColor} />
          ) : (
            <p className="py-8 text-center text-xs text-neutral-400">No bills in this window</p>
          )}
        </Panel>

        {/* Cost breakdown — charcoal mini-panel, layered for depth */}
        <Panel tone="dark" className="lg:col-span-2">
          <p className="label-eyebrow mb-1 text-[var(--color-primary)]">Cost Breakdown</p>
          <p className="text-2xl font-bold leading-none tabular-nums">{formatCurrency(cost.total)}</p>
          <p className="mt-0.5 text-2xs text-white/50">total operational spend</p>
          <ul className="mt-4 space-y-3">
            {COST_BANDS.map((band) => {
              const amount = cost[band.key];
              const pct = Math.round((amount / maxCostBand) * 100);
              const share = cost.total > 0 ? Math.round((amount / cost.total) * 100) : 0;
              return (
                <li key={band.key}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2 font-medium text-white/90">
                      <span className="size-2.5 rounded-full" style={{ background: band.color }} aria-hidden />
                      {band.label}
                    </span>
                    <span className="tabular-nums text-white/90">
                      {formatCurrency(amount)}
                      <span className="ml-1 text-white/40">· {share}%</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full w-full origin-left rounded-full transition-transform" style={{ transform: `scaleX(${pct / 100})`, background: band.color }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </section>
  );
}

/* ── Incentives ledger — compact four-figure strip ── */
export function IncentivesSection({ incentives }: { incentives: ManagementPayload['incentives'] }) {
  return (
    <section className="space-y-3">
      <SectionHeader eyebrow="Crew" title="Incentives" />
      <Panel>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          <div>
            <dt className="text-2xs font-semibold uppercase tracking-label text-neutral-500">Total</dt>
            <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-charcoal">{formatCurrency(incentives.total)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-semibold uppercase tracking-label text-neutral-500">Pending</dt>
            <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-warning">{formatCurrency(incentives.pending)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-semibold uppercase tracking-label text-neutral-500">Approved</dt>
            <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-charcoal">{formatCurrency(incentives.approved)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-semibold uppercase tracking-label text-neutral-500">Paid</dt>
            <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-success">{formatCurrency(incentives.paid)}</dd>
          </div>
        </dl>
      </Panel>
    </section>
  );
}
