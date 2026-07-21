'use client';

import { useQuery } from '@tanstack/react-query';
import { LineChart, Donut, BarList, StatTile, statusColor } from '@/components/charts';
import ExportButton from '@/components/ui/ExportButton';
import { formatCurrency } from '@/lib/utils';
import { useDashboardFilters } from './FilterContext';
import type { ApiResponse, ManagementPayload } from '@/server/dashboards/types';

// ── Section header — eyebrow + title for editorial hierarchy ──────────────
// Mirrors the FleetDashboard / analytics treatment: a gold eyebrow over a bold
// title so each band reads as a deliberate section, not an undifferentiated card.
function SectionHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600">{eyebrow}</p>
        <h2 className="mt-0.5 text-lg font-bold text-charcoal">{title}</h2>
      </div>
      {action}
    </div>
  );
}

// ── Panel — the canonical warm-bordered surface used across the dashboards ──
function Panel({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`rounded-xl border border-neutral-200 bg-white p-5 ${className}`}>{children}</div>
  );
}

// ── Panel caption — quiet title above a chart, with optional trailing note ──
function PanelCaption({ title, note }: { title: string; note?: string }) {
  return (
    <p className="mb-4 text-xs font-semibold text-charcoal">
      {title}
      {note && <span className="font-normal text-neutral-400"> · {note}</span>}
    </p>
  );
}

const EXPORT_ITEMS = [{ type: 'management', label: 'management report' }];

// Cost-band swatches — semantic, not decorative: charges (charcoal, the bulk),
// tow (amber, recovery spend), workshop (red, repair spend).
const COST_BANDS = [
  { key: 'charges', label: 'Customer Charges', color: '#1C1C1E' },
  { key: 'tow', label: 'Tow Cost', color: '#f59e0b' },
  { key: 'workshop', label: 'Workshop', color: '#ef4444' },
] as const;

export default function ManagementDashboard() {
  const { filters } = useDashboardFilters();
  const { from, to, period, branch } = filters;

  const { data, isPending, isError, error, refetch, isFetching } = useQuery<ManagementPayload>({
    queryKey: ['dash-management', from, to, period, branch],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      params.set('period', period);
      if (branch) params.set('branch', branch);
      const res = await fetch(`/api/dashboards/management?${params.toString()}`);
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error ?? `HTTP ${res.status}`);
      }
      let json: ApiResponse<ManagementPayload>;
      try {
        json = (await res.json()) as ApiResponse<ManagementPayload>;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      return json.data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  // ── Loading — skeleton that traces the real bento shape ──
  if (isPending) {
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

  // ── Error — inline, non-destructive, retryable ──
  if (isError) {
    return (
      <div className="rounded-xl border border-red-100 bg-red-50/60 p-8 text-center">
        <p className="text-sm font-semibold text-red-700">Couldn&apos;t load the management dashboard</p>
        <p className="mt-1 text-xs text-red-600/80">
          {error instanceof Error ? error.message : 'The dashboard service returned an error.'}
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
        >
          Retry
        </button>
      </div>
    );
  }

  // ── Derived figures ──
  const { runRate, cost, vehicleStatus, jobStatus, incentives, billsValue } = data;

  const jobsTotal = runRate.reduce((s, b) => s + b.count, 0);
  const runRatePoints = runRate.map((b) => ({ date: b.bucket, count: b.count }));
  const billsOutstanding = billsValue
    .filter((b) => b.label.toUpperCase() !== 'PAID')
    .reduce((s, b) => s + b.count, 0);

  const periodLabel = period === 'day' ? 'per day' : period === 'week' ? 'per week' : 'per month';
  const incentivesSub =
    incentives.pending > 0
      ? `${formatCurrency(incentives.pending)} pending`
      : `${formatCurrency(incentives.total)} earned`;

  const hasAnyData =
    jobsTotal > 0 ||
    cost.total > 0 ||
    vehicleStatus.length > 0 ||
    jobStatus.length > 0 ||
    billsValue.length > 0 ||
    incentives.total > 0;

  // ── Fully empty window — distinct from error, offers the obvious next move ──
  if (!hasAnyData) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center">
        <p className="text-sm font-semibold text-charcoal">Nothing to report for this window</p>
        <p className="mx-auto mt-1 max-w-sm text-xs text-neutral-500">
          No jobs, cost, or billing activity matched the selected date range and branch. Widen the
          range or clear the branch filter to see more.
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-charcoal transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          Refresh
        </button>
      </div>
    );
  }

  // a11y chart summaries
  const vehicleSummary = vehicleStatus.length
    ? `Vehicle status: ${vehicleStatus.map((v) => `${v.count} ${v.label.replace(/_/g, ' ').toLowerCase()}`).join(', ')}`
    : 'Vehicle status: no data';
  const jobSummary = jobStatus.length
    ? `Job status: ${jobStatus.map((j) => `${j.count} ${j.label.replace(/_/g, ' ').toLowerCase()}`).join(', ')}`
    : 'Job status: no data';

  const maxCostBand = Math.max(cost.charges, cost.tow, cost.workshop, 1);

  return (
    <div className="space-y-8 animate-fade-in">
      {/* ── Hero stat band ── */}
      <section className="space-y-3">
        <SectionHeader
          eyebrow="Executive Roll-up"
          title="Management Overview"
          action={
            <div className="flex items-center gap-3">
              {isFetching && (
                <span className="hidden text-[11px] font-medium text-neutral-400 sm:inline" aria-live="polite">
                  Refreshing…
                </span>
              )}
              <ExportButton items={EXPORT_ITEMS} label="Export to Excel" />
            </div>
          }
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="Total Cost"
            value={formatCurrency(cost.total)}
            sub="charges · tow · workshop"
            accent="red"
          />
          <StatTile
            label="Jobs"
            value={jobsTotal}
            sub={`run-rate ${periodLabel}`}
            accent="charcoal"
          />
          <StatTile
            label="Incentives Paid"
            value={formatCurrency(incentives.paid)}
            sub={incentivesSub}
            accent="green"
          />
          <StatTile
            label="Bills Outstanding"
            value={formatCurrency(billsOutstanding)}
            sub="excludes paid"
            accent={billsOutstanding > 0 ? 'amber' : 'green'}
          />
        </div>
      </section>

      {/* ── Run-rate hero chart — full width ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Volume" title="Job Run-rate" />
        <Panel>
          <PanelCaption title="Jobs created per period" note={`${jobsTotal.toLocaleString()} total · bucketed ${periodLabel}`} />
          <LineChart points={runRatePoints} label="Jobs created over the selected period" valueSuffix="jobs" />
        </Panel>
      </section>

      {/* ── Posture donuts — fleet + jobs side by side ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Posture" title="Fleet & Job Status" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel>
            <PanelCaption title="Vehicle status" note="current fleet posture" />
            <div role="img" aria-label={vehicleSummary}>
              <Donut items={vehicleStatus} colorFn={statusColor} centerLabel="VEHICLES" />
            </div>
          </Panel>
          <Panel>
            <PanelCaption title="Job status" note="in selected window" />
            <div role="img" aria-label={jobSummary}>
              <Donut items={jobStatus} colorFn={statusColor} centerLabel="JOBS" />
            </div>
          </Panel>
        </div>
      </section>

      {/* ── Financial band — billable value + cost composition ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Financials" title="Billable Value & Cost" />
        <div className="grid gap-4 lg:grid-cols-5">
          {/* Bills by status — wider, the primary financial story */}
          <Panel className="lg:col-span-3">
            <PanelCaption title="Billable value by status" note={`${formatCurrency(billsOutstanding)} outstanding`} />
            {billsValue.length > 0 ? (
              <BarList items={billsValue} valueFormat={formatCurrency} colorFn={statusColor} />
            ) : (
              <p className="py-8 text-center text-xs text-neutral-400">No bills in this window</p>
            )}
          </Panel>

          {/* Cost breakdown — charcoal mini-panel, layered for depth */}
          <Panel className="lg:col-span-2 bg-charcoal text-white border-charcoal">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">Cost Breakdown</p>
            <p className="text-2xl font-bold leading-none tabular-nums">{formatCurrency(cost.total)}</p>
            <p className="mt-0.5 text-[11px] text-white/50">total operational spend</p>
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

      {/* ── Incentives ledger — compact four-figure strip ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Crew" title="Incentives" />
        <Panel>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-label text-neutral-500">Total</dt>
              <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-charcoal">{formatCurrency(incentives.total)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-label text-neutral-500">Pending</dt>
              <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-amber-600">{formatCurrency(incentives.pending)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-label text-neutral-500">Approved</dt>
              <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-charcoal">{formatCurrency(incentives.approved)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-label text-neutral-500">Paid</dt>
              <dd className="mt-1 text-2xl font-bold leading-none tabular-nums text-emerald-600">{formatCurrency(incentives.paid)}</dd>
            </div>
          </dl>
        </Panel>
      </section>
    </div>
  );
}
