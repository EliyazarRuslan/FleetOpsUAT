'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import StatTile from '@/components/charts/StatTile';
import GroupedBar from '@/components/charts/GroupedBar';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import { CHART } from '@/components/charts/chart-tokens';
import UtilizationTrend, { type TrendPoint } from './UtilizationTrend';
import type { UtilizationReport, UtilizationVehicle } from '@/server/utilization';

const TREND_RANGES = [30, 90] as const;

function fmtAsOf(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Singapore' });
  } catch {
    return iso;
  }
}

/** Section shell — gold-eyebrow card header matching the analytics surfaces. */
function Panel({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <p className="font-display text-[11px] font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">{eyebrow}</p>
      <h2 className="font-display mt-0.5 text-base font-semibold text-charcoal">{title}</h2>
      {sub && <p className="mt-0.5 text-xs text-neutral-500">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function VehicleChips({ vehicles }: { vehicles: UtilizationVehicle[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {vehicles.map((v) => (
        <span key={v.plate} className="inline-flex items-center gap-1 rounded-md bg-white/70 px-2 py-1 font-mono text-xs font-semibold text-charcoal">
          {v.plate}
          {v.covers && <span className="font-sans font-normal text-neutral-500">→ {v.covers}</span>}
        </span>
      ))}
    </div>
  );
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- single cohesive dashboard: KPI strip + trend + reconciliation table share one filter/query state; splitting would thread 6+ props through purely visual children
export default function UtilizationDashboard() {
  const [product, setProduct] = useState('ALL');
  const [trendDays, setTrendDays] = useState<(typeof TREND_RANGES)[number]>(30);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<{ success: boolean; data: UtilizationReport; error?: string }>({
    // v2: report shape gained foReplacement/foShortTerm/committed — versioned
    // key so a cached v1 response can never hydrate the new component.
    queryKey: ['utilization', 'v2', product],
    queryFn: async () => {
      const res = await fetch(`/api/utilization?product=${encodeURIComponent(product)}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to load report');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to load report');
      return json;
    },
    staleTime: 5 * 60_000,
  });

  const trend = useQuery<{ success: boolean; data: TrendPoint[]; code?: string; error?: string }>({
    queryKey: ['utilization-trend', product, trendDays],
    queryFn: async () => {
      const res = await fetch(`/api/utilization/trend?days=${trendDays}&product=${encodeURIComponent(product)}`);
      if (!res.ok) throw new Error('Failed to load trend');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });

  const report = data?.data;

  if (isLoading) {
    return <div className="flex items-center justify-center py-24"><Spinner /></div>;
  }
  if (isError || !report) {
    return (
      <div className="card border-red-200 bg-red-50/60 p-5 text-sm text-red-700">
        Failed to load the utilization report (MX mirror may be unreachable).{' '}
        <button type="button" onClick={() => refetch()} className="interactive font-semibold underline underline-offset-2">Retry</button>
      </div>
    );
  }

  const t = report.totals;
  const uplift = parseFloat((t.combinedRate - t.mxRate).toFixed(1));
  const foOut = t.foReplacement + t.foShortTerm;
  const subgroupRows = report.groups.map((g) => ({
    name: g.product === 'ALL' || product !== 'ALL' ? g.subgroup : `${g.subgroup} · ${g.product}`,
    'MX Hired Out': g.mxHired,
    'Replacement Out': g.foReplacement,
    'Short Term Out': g.foShortTerm,
    'Committed (Reserved)': g.committed,
    'Not Utilized': g.total - g.utilized - g.committed,
  }));

  return (
    <div className="space-y-4">
      {/* Filter row — product scope + freshness + refresh */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg bg-neutral-100 p-1" role="group" aria-label="Product">
          {['ALL', ...report.products].map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={product === p}
              onClick={() => setProduct(p)}
              className={`interactive rounded-md px-3 py-1.5 text-xs font-semibold ${product === p ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:text-charcoal'}`}
            >
              {p === 'ALL' ? 'All Products' : p}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-neutral-400">
          {report.source === 'maximo-live' ? 'Live from MX mirror' : 'Nightly mirror'} · as of {fmtAsOf(report.asOf)}
        </span>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="interactive inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
        >
          {isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Eligible Fleet" value={t.total} sub="MX universe · excl. PDI / SOLD / DECOM" />
        <StatTile label="MX Hired Out" value={t.mxHired} sub={`${t.mxRate}% — active CA agreements`} />
        <StatTile
          label="FleetOps Adjustment"
          value={`+${foOut}`}
          sub={`${t.foReplacement} replacement · ${t.foShortTerm} short term`}
          accent="amber"
        />
        <StatTile
          label="Combined Utilization"
          value={`${t.combinedRate}%`}
          sub={`${t.utilized} of ${t.total} · +${uplift} pts vs MX-only`}
          accent="green"
        />
        <StatTile
          label="Committed"
          value={t.committed}
          sub="Reserved for repl. / short term — held, not out"
        />
      </div>

      {report.source === 'fleet-listing-mirror' && (
        <div className="card border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-800">
          <span className="font-bold uppercase tracking-label">Degraded source.</span>{' '}
          Live MX (Fabric) mirror unreachable — showing the nightly Fleet Listing sync
          {report.mirrorSyncedAt ? ` (synced ${fmtAsOf(report.mirrorSyncedAt)})` : ''}. Grouping falls back to
          vehicle type, hired-out uses the customer-name proxy, and the product filter is unavailable.
          Daily snapshots pause while degraded so the trend never records proxy numbers.
        </div>
      )}

      {/* Data-quality banners — never silently merged */}
      {report.conflicts.length > 0 && (
        <div className="card border-amber-200 bg-amber-50/70 p-4">
          <p className="text-xs font-bold text-amber-800">
            {report.conflicts.length} conflict{report.conflicts.length > 1 ? 's' : ''} — MX shows HIRED and FleetOps shows Replacement out
          </p>
          <p className="mb-2 mt-0.5 text-xs text-amber-700">Same vehicle in two revenue states. Counted once (not double), but ops should reconcile these.</p>
          <VehicleChips vehicles={report.conflicts} />
        </div>
      )}
      {report.unknownPlates.length > 0 && (
        <div className="card border-red-200 bg-red-50/60 p-4">
          <p className="text-xs font-bold text-red-700">
            {report.unknownPlates.length} FleetOps replacement plate{report.unknownPlates.length > 1 ? 's' : ''} not in the MX eligible fleet
          </p>
          <p className="mb-2 mt-0.5 text-xs text-red-600">Excluded from every count — fix the plate or the MX asset record.</p>
          <div className="flex flex-wrap gap-1.5">
            {report.unknownPlates.map((u) => (
              <span key={u.plate} className="rounded-md bg-white/70 px-2 py-1 font-mono text-xs font-semibold text-charcoal">
                {u.plate}{u.covers ? <span className="font-sans font-normal text-neutral-500"> → {u.covers}</span> : null}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Subgroup composition */}
      <Panel
        eyebrow="By subgroup"
        title="Fleet composition per vehicle subgroup"
        sub="Each bar is the full subgroup: MX-hired + FleetOps replacement uplift + not utilized."
      >
        <GroupedBar
          data={subgroupRows}
          xKey="name"
          stacked
          height={280}
          bars={[
            { key: 'MX Hired Out', label: 'MX Hired Out', color: CHART.charcoal },
            { key: 'Replacement Out', label: 'Replacement Out', color: CHART.primary },
            { key: 'Short Term Out', label: 'Short Term Out', color: CHART.sky },
            { key: 'Committed (Reserved)', label: 'Committed (Reserved)', color: CHART.orange },
            { key: 'Not Utilized', label: 'Not Utilized', color: CHART.grid },
          ]}
        />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Rate table */}
        <Panel eyebrow="Rates" title="Utilization by subgroup" sub="Combined = MX hired OR FleetOps replacement out, per vehicle.">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-[11px] uppercase tracking-label text-neutral-500">
                  <th className="py-2 pr-3">Subgroup</th>
                  <th className="py-2 pr-3 text-right">Fleet</th>
                  <th className="py-2 pr-3 text-right">MX Hired</th>
                  <th className="py-2 pr-3 text-right">FO Out</th>
                  <th className="py-2 pr-3 text-right">Committed</th>
                  <th className="py-2 pr-3 text-right">MX %</th>
                  <th className="py-2 text-right">Combined %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {report.groups.map((g) => (
                  <tr key={`${g.product}-${g.subgroup}`} className="hover:bg-neutral-50/60">
                    <td className="py-2 pr-3 font-semibold text-charcoal">
                      {g.subgroup}
                      {product === 'ALL' && <span className="ml-1.5 font-normal text-neutral-400">{g.product}</span>}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{g.total}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{g.mxHired}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--color-warning)]">{g.foReplacement + g.foShortTerm > 0 ? `+${g.foReplacement + g.foShortTerm}` : '—'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{g.committed || '—'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{g.mxRate}%</td>
                    <td className="py-2 text-right font-semibold tabular-nums text-charcoal">{g.combinedRate}%</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-neutral-300 font-bold text-charcoal">
                  <td className="py-2 pr-3">TOTAL</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{t.total}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{t.mxHired}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-[var(--color-warning)]">+{foOut}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{t.committed}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{t.mxRate}%</td>
                  <td className="py-2 text-right tabular-nums">{t.combinedRate}%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>

        {/* Trend */}
        <Panel eyebrow="Trend" title="Utilization over time" sub="Daily 23:50 snapshot — MX-only vs combined rate.">
          <div className="mb-3 flex gap-1 rounded-lg bg-neutral-100 p-1 w-fit" role="group" aria-label="Trend range">
            {TREND_RANGES.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={trendDays === d}
                onClick={() => setTrendDays(d)}
                className={`interactive rounded-md px-2.5 py-1 text-xs font-semibold ${trendDays === d ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:text-charcoal'}`}
              >
                {d}d
              </button>
            ))}
          </div>
          {trend.data?.code === 'NOT_MIGRATED' ? (
            <div className="flex h-[220px] items-center justify-center rounded-lg bg-neutral-50 px-6 text-center text-xs text-neutral-500">
              Trend history starts once the snapshot table is migrated —<br />run scripts/add-utilization-snapshots.ts, snapshots write nightly at 23:50.
            </div>
          ) : (
            <UtilizationTrend points={trend.data?.data ?? []} height={220} />
          )}
        </Panel>
      </div>

      {/* Adjustment drill-down — the audit trail for the uplift */}
      <Panel
        eyebrow="Drill-down"
        title={`FleetOps adjustments (${report.adjustments.length})`}
        sub="Vehicles MX reports as not hired but FleetOps has out with a customer (replacement cover or short-term rental) — the exact uplift, plate by plate."
      >
        {report.adjustments.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-400">No replacement or short-term vehicles out right now.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-[11px] uppercase tracking-label text-neutral-500">
                  <th className="py-2 pr-3">Vehicle</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Subgroup</th>
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">MX Status</th>
                  <th className="py-2">Covering</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {report.adjustments.map((v) => (
                  <tr key={v.plate} className="hover:bg-neutral-50/60">
                    <td className="py-2 pr-3 font-mono font-semibold text-charcoal">{v.plate}</td>
                    <td className="py-2 pr-3">
                      <StatusBadge tone={v.foCategory === 'replacement' ? 'warning' : 'info'} size="sm">
                        {v.foCategory === 'replacement' ? 'Replacement' : 'Short Term'}
                      </StatusBadge>
                    </td>
                    <td className="py-2 pr-3">{v.subgroup}</td>
                    <td className="py-2 pr-3 text-neutral-500">{v.product}</td>
                    <td className="py-2 pr-3">
                      <StatusBadge tone={v.mxStatus === 'IDLE' ? 'warning' : 'neutral'} size="sm">{v.mxStatus || '—'}</StatusBadge>
                    </td>
                    <td className="py-2 font-mono text-neutral-600">{v.covers ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Committed — reserved vehicles, deliberately outside the utilization % */}
      {(report.committed?.length ?? 0) > 0 && (
        <Panel
          eyebrow="Committed"
          title={`Reserved vehicles (${report.committed.length})`}
          sub="Reserved For Replacement / Short Term — held for a booking, not physically out. Shown separately; never counted in the utilization percentage."
        >
          <div className="flex flex-wrap gap-1.5">
            {report.committed.map((v) => (
              <span key={v.plate} className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-2 py-1 font-mono text-xs font-semibold text-charcoal">
                {v.plate}
                <span className="font-sans font-normal text-neutral-500">{v.subgroup}</span>
                {v.covers && <span className="font-sans font-normal text-neutral-500">→ {v.covers}</span>}
              </span>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}
