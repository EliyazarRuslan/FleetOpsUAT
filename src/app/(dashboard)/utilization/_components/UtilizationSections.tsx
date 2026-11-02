'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import UtilizationTrend, { type TrendPoint } from './UtilizationTrend';
import { fmtAsOf, TREND_RANGES, type TrendRange } from './utilization.helpers';
import type { UtilizationGroup, UtilizationReport, UtilizationVehicle } from '@/server/utilization';

/* ----------------------------------------------------------------------------
 * UtilizationDashboard — render sections. Banners and panels own their own
 * empty guards so the dashboard body only composes.
 * -------------------------------------------------------------------------- */

export interface TrendResponse {
  success: boolean;
  data: TrendPoint[];
  code?: string;
  error?: string;
}

/** Section shell — gold-eyebrow card header matching the analytics surfaces. */
export function Panel({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <p className="font-display text-2xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">{eyebrow}</p>
      <h2 className="font-display mt-0.5 text-base font-semibold text-ink">{title}</h2>
      {sub && <p className="mt-0.5 text-xs text-neutral-500">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function VehicleChips({ vehicles }: { vehicles: UtilizationVehicle[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {vehicles.map((v) => (
        <span key={v.plate} className="inline-flex items-center gap-1 rounded-md bg-surface-raised/70 px-2 py-1 font-mono text-xs font-semibold text-ink">
          {v.plate}
          {v.covers && <span className="font-sans font-normal text-neutral-500">→ {v.covers}</span>}
        </span>
      ))}
    </div>
  );
}

/* ── Filter row — product scope + freshness + refresh ─────────────────────── */
export function FilterRow({
  products,
  product,
  onProduct,
  source,
  asOf,
  isFetching,
  onRefresh,
}: {
  products: string[];
  product: string;
  onProduct: (p: string) => void;
  source: UtilizationReport['source'];
  asOf: string;
  isFetching: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex gap-1 rounded-lg bg-neutral-100 p-1" role="group" aria-label="Product">
        {['ALL', ...products].map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={product === p}
            onClick={() => onProduct(p)}
            className={`interactive rounded-md px-3 py-1.5 text-xs font-semibold ${product === p ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:text-ink'}`}
          >
            {p === 'ALL' ? 'All Products' : p}
          </button>
        ))}
      </div>
      <span className="ml-auto text-xs text-neutral-400">
        {source === 'maximo-live' ? 'Live from MX mirror' : 'Nightly mirror'} · as of {fmtAsOf(asOf)}
      </span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={isFetching}
        className="interactive inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-surface-raised px-3 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
      >
        {isFetching ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  );
}

/* ── Degraded-source banner ───────────────────────────────────────────────── */
export function DegradedSourceBanner({ report }: { report: UtilizationReport }) {
  if (report.source !== 'fleet-listing-mirror') return null;
  return (
    <div className="card border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/70 p-4 text-xs text-[var(--status-warning-fg)]">
      <span className="font-bold uppercase tracking-label">Degraded source.</span>{' '}
      Live MX (Fabric) mirror unreachable — showing the nightly Fleet Listing sync
      {report.mirrorSyncedAt ? ` (synced ${fmtAsOf(report.mirrorSyncedAt)})` : ''}. Grouping falls back to
      vehicle type, hired-out uses the customer-name proxy, and the product filter is unavailable.
      Daily snapshots pause while degraded so the trend never records proxy numbers.
    </div>
  );
}

/* ── Data-quality banners — never silently merged ─────────────────────────── */
export function ConflictsBanner({ conflicts }: { conflicts: UtilizationVehicle[] }) {
  if (conflicts.length === 0) return null;
  return (
    <div className="card border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/70 p-4">
      <p className="text-xs font-bold text-[var(--status-warning-fg)]">
        {conflicts.length} conflict{conflicts.length > 1 ? 's' : ''} — MX shows HIRED and FleetOps shows Replacement out
      </p>
      <p className="mb-2 mt-0.5 text-xs text-[var(--status-warning-fg)]">Same vehicle in two revenue states. Counted once (not double), but ops should reconcile these.</p>
      <VehicleChips vehicles={conflicts} />
    </div>
  );
}

export function UnknownPlatesBanner({ unknownPlates }: { unknownPlates: UtilizationReport['unknownPlates'] }) {
  if (unknownPlates.length === 0) return null;
  return (
    <div className="card border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/60 p-4">
      <p className="text-xs font-bold text-[var(--status-danger-fg)]">
        {unknownPlates.length} FleetOps replacement plate{unknownPlates.length > 1 ? 's' : ''} not in the MX eligible fleet
      </p>
      <p className="mb-2 mt-0.5 text-xs text-[var(--status-danger-fg)]">Excluded from every count — fix the plate or the MX asset record.</p>
      <div className="flex flex-wrap gap-1.5">
        {unknownPlates.map((u) => (
          <span key={u.plate} className="rounded-md bg-surface-raised/70 px-2 py-1 font-mono text-xs font-semibold text-ink">
            {u.plate}{u.covers ? <span className="font-sans font-normal text-neutral-500"> → {u.covers}</span> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Rate table ───────────────────────────────────────────────────────────── */
export function RatesTable({
  groups,
  totals,
  product,
  foOut,
}: {
  groups: UtilizationGroup[];
  totals: UtilizationGroup;
  product: string;
  foOut: number;
}) {
  const t = totals;
  return (
    <Panel eyebrow="Rates" title="Utilization by subgroup" sub="Combined = MX hired OR FleetOps replacement out, per vehicle.">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-neutral-200 text-left text-2xs uppercase tracking-label text-neutral-500">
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
            {groups.map((g) => (
              <tr key={`${g.product}-${g.subgroup}`} className="hover:bg-neutral-50/60">
                <td className="py-2 pr-3 font-semibold text-ink">
                  {g.subgroup}
                  {product === 'ALL' && <span className="ml-1.5 font-normal text-neutral-400">{g.product}</span>}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">{g.total}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{g.mxHired}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-[var(--status-warning-fg)]">{g.foReplacement + g.foShortTerm > 0 ? `+${g.foReplacement + g.foShortTerm}` : '—'}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{g.committed || '—'}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{g.mxRate}%</td>
                <td className="py-2 text-right font-semibold tabular-nums text-ink">{g.combinedRate}%</td>
              </tr>
            ))}
            <tr className="border-t-2 border-neutral-300 font-bold text-ink">
              <td className="py-2 pr-3">TOTAL</td>
              <td className="py-2 pr-3 text-right tabular-nums">{t.total}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{t.mxHired}</td>
              <td className="py-2 pr-3 text-right tabular-nums text-[var(--status-warning-fg)]">+{foOut}</td>
              <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{t.committed}</td>
              <td className="py-2 pr-3 text-right tabular-nums text-neutral-500">{t.mxRate}%</td>
              <td className="py-2 text-right tabular-nums">{t.combinedRate}%</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/* ── Trend ────────────────────────────────────────────────────────────────── */
export function TrendPanel({
  trendDays,
  onTrendDays,
  trend,
}: {
  trendDays: TrendRange;
  onTrendDays: (d: TrendRange) => void;
  trend: TrendResponse | undefined;
}) {
  return (
    <Panel eyebrow="Trend" title="Utilization over time" sub="Daily 23:50 snapshot — MX-only vs combined rate.">
      <div className="mb-3 flex gap-1 rounded-lg bg-neutral-100 p-1 w-fit" role="group" aria-label="Trend range">
        {TREND_RANGES.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={trendDays === d}
            onClick={() => onTrendDays(d)}
            className={`interactive rounded-md px-2.5 py-1 text-xs font-semibold ${trendDays === d ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:text-ink'}`}
          >
            {d}d
          </button>
        ))}
      </div>
      {trend?.code === 'NOT_MIGRATED' ? (
        <div className="flex h-[220px] items-center justify-center rounded-lg bg-neutral-50 px-6 text-center text-xs text-neutral-500">
          Trend history starts once the snapshot table is migrated —<br />run scripts/add-utilization-snapshots.ts, snapshots write nightly at 23:50.
        </div>
      ) : (
        <UtilizationTrend points={trend?.data ?? []} height={220} />
      )}
    </Panel>
  );
}

/* ── Adjustment drill-down — the audit trail for the uplift ───────────────── */
export function AdjustmentsPanel({ adjustments }: { adjustments: UtilizationVehicle[] }) {
  return (
    <Panel
      eyebrow="Drill-down"
      title={`FleetOps adjustments (${adjustments.length})`}
      sub="Vehicles MX reports as not hired but FleetOps has out with a customer (replacement cover or short-term rental) — the exact uplift, plate by plate."
    >
      {adjustments.length === 0 ? (
        <p className="py-6 text-center text-xs text-neutral-400">No replacement or short-term vehicles out right now.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-2xs uppercase tracking-label text-neutral-500">
                <th className="py-2 pr-3">Vehicle</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3">Subgroup</th>
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3">MX Status</th>
                <th className="py-2">Covering</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {adjustments.map((v) => (
                <tr key={v.plate} className="hover:bg-neutral-50/60">
                  <td className="py-2 pr-3 font-mono font-semibold text-ink">{v.plate}</td>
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
  );
}

/* ── Committed — reserved vehicles, deliberately outside the utilization % ── */
export function CommittedPanel({ committed }: { committed: UtilizationVehicle[] }) {
  if ((committed?.length ?? 0) === 0) return null;
  return (
    <Panel
      eyebrow="Committed"
      title={`Reserved vehicles (${committed.length})`}
      sub="Reserved For Replacement / Short Term — held for a booking, not physically out. Shown separately; never counted in the utilization percentage."
    >
      <div className="flex flex-wrap gap-1.5">
        {committed.map((v) => (
          <span key={v.plate} className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-2 py-1 font-mono text-xs font-semibold text-ink">
            {v.plate}
            <span className="font-sans font-normal text-neutral-500">{v.subgroup}</span>
            {v.covers && <span className="font-sans font-normal text-neutral-500">→ {v.covers}</span>}
          </span>
        ))}
      </div>
    </Panel>
  );
}
