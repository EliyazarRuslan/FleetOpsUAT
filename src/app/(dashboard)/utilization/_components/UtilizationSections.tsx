'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import GroupedBar from '@/components/charts/GroupedBar';
import { CHART } from '@/components/charts/chart-tokens';
import Tabs from '@/components/ui/tabs';
import { TD, TH } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import type { UtilizationGroup, UtilizationReport } from '@/server/utilization';
import UtilizationTrend, { type TrendPoint } from './UtilizationTrend';
import { buildSubgroupRows, SUBGROUP_SERIES, subgroupLabel, TOP_SUBGROUPS } from './subgroupChart';
import { fmtUplift, productTabItems, showProductTabs, showTrendRanges, TREND_TAB_ITEMS, type TrendRange } from './utilization.helpers';

/* ----------------------------------------------------------------------------
 * UtilizationDashboard — render sections. Panels own their own empty guards
 * so the dashboard body only composes.
 * -------------------------------------------------------------------------- */

export interface TrendResponse {
  success: boolean;
  data: TrendPoint[];
  /** Oldest snapshot date in scope (any age); null with no history. */
  earliest?: string | null;
  code?: string;
  error?: string;
}

/**
 * Flat section: heading + optional caption on the gutter, then the body. A
 * `bleed` body (a table with its own tinted header row) runs edge to edge;
 * any other body sits on the gutter.
 */
export function Panel({ title, sub, bleed = false, children }: { title: string; sub?: string; bleed?: boolean; children: React.ReactNode }) {
  return (
    <section className="flat-section utilization-panel">
      <div className="flat-gutter">
        <h2 className="section-title">{title}</h2>
        {sub && <p className="mt-0.5 text-sm text-neutral-500">{sub}</p>}
      </div>
      <div className={bleed ? 'mt-3' : 'flat-gutter mt-3'}>{children}</div>
    </section>
  );
}


/* ── Filter row — product scope + freshness + refresh ─────────────────────── */
export function FilterRow({
  products, product, onProduct, source, asOf, isFetching, onRefresh,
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
    <div className="flat-toolbar flex flex-wrap items-center gap-3">
      {showProductTabs(products) && (
        <Tabs items={productTabItems(products)} value={product} onChange={onProduct} ariaLabel="Product" className="min-w-0 flex-1" />
      )}
      <span className="ml-auto text-sm text-neutral-500">
        {source === 'maximo-live' ? 'Live from MX mirror' : 'Nightly mirror'} · as of {fmtDateTime(asOf, asOf)}
      </span>
      <Button variant="command" size="sm" onClick={onRefresh} disabled={isFetching}>
        {isFetching ? 'Refreshing…' : 'Refresh'}
      </Button>
    </div>
  );
}

/* ── Subgroup composition chart ───────────────────────────────────────────── */
const SUBGROUP_BARS = [
  { key: SUBGROUP_SERIES.mxHired, label: SUBGROUP_SERIES.mxHired, color: CHART.sky },
  { key: SUBGROUP_SERIES.replacement, label: SUBGROUP_SERIES.replacement, color: CHART.primary },
  { key: SUBGROUP_SERIES.shortTerm, label: SUBGROUP_SERIES.shortTerm, color: CHART.primaryLight },
  { key: SUBGROUP_SERIES.committed, label: SUBGROUP_SERIES.committed, color: CHART.neutral },
  { key: SUBGROUP_SERIES.notUtilized, label: SUBGROUP_SERIES.notUtilized, color: CHART.grid },
];

export function SubgroupPanel({ groups, product }: { groups: UtilizationGroup[]; product: string }) {
  const rows = buildSubgroupRows(groups, product);
  return (
    <Panel
      title="Fleet composition by subgroup"
      sub={`Largest ${TOP_SUBGROUPS} subgroups, the rest summed as Other. Each bar is MX hired + FleetOps uplift + not utilized.`}
    >
      {rows.length === 0 ? (
        <EmptyState compact bare title="No vehicles in this scope" />
      ) : (
        <GroupedBar data={rows} xKey="name" stacked height={280} bars={SUBGROUP_BARS} />
      )}
    </Panel>
  );
}

/* ── Rate table ───────────────────────────────────────────────────────────── */
const NUM = `${TD} text-right tabular-nums`;
const NUM_TH = `${TH} text-right`;

function RateCells({ g, uplift }: { g: UtilizationGroup; uplift: string }) {
  return (
    <>
      <td className={NUM}>{g.total}</td>
      <td className={NUM}>{g.mxHired}</td>
      <td className={NUM}>{uplift}</td>
      <td className={`${NUM} text-neutral-500`}>{g.committed || '—'}</td>
      <td className={`${NUM} text-neutral-500`}>{g.mxRate}%</td>
      <td className={`${NUM} font-semibold text-ink`}>{g.combinedRate}%</td>
    </>
  );
}

export function RatesTable({ groups, totals, product }: { groups: UtilizationGroup[]; totals: UtilizationGroup; product: string }) {
  return (
    <Panel title="Utilization by subgroup" sub="Combined = MX hired or FleetOps replacement out, per vehicle." bleed>
      <div className="overflow-x-auto">
        <table className="flat-tinted-table w-full text-sm">
          <thead className="border-b border-[var(--color-warm-border)]">
            <tr>
              <th scope="col" className={TH}>Subgroup</th>
              <th scope="col" className={NUM_TH}>Fleet</th>
              <th scope="col" className={NUM_TH}>MX hired</th>
              <th scope="col" className={NUM_TH}>FO out</th>
              <th scope="col" className={NUM_TH}>Committed</th>
              <th scope="col" className={NUM_TH}>MX %</th>
              <th scope="col" className={NUM_TH}>Combined %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {groups.map((g) => (
              <tr key={`${g.product}-${g.subgroup}`} className="hover:bg-neutral-50/60">
                <td className={`${TD} min-w-[10rem] font-medium text-ink`}>{subgroupLabel(g, product)}</td>
                <RateCells g={g} uplift={fmtUplift(g.foReplacement + g.foShortTerm)} />
              </tr>
            ))}

          </tbody>
          <tfoot className="border-t border-neutral-300 font-semibold text-ink">
            <tr>
              <th scope="row" className={`${TD} text-left`}>Total</th>
              <RateCells g={totals} uplift={`+${totals.foReplacement + totals.foShortTerm}`} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

/* ── Trend ────────────────────────────────────────────────────────────────── */
export function TrendPanel({
  trendDays, onTrendDays, trend,
}: {
  trendDays: TrendRange;
  onTrendDays: (d: TrendRange) => void;
  trend: TrendResponse | undefined;
}) {
  return (
    <Panel title="Utilization over time" sub="Daily 23:50 snapshot, MX only vs combined rate.">
      {/* 30 vs 90 days only differ once history goes back past 30 days. */}
      {(trendDays !== 30 || showTrendRanges(trend?.earliest)) && (
        <Tabs
          items={TREND_TAB_ITEMS}
          value={String(trendDays)}
          onChange={(id) => onTrendDays(Number(id) as TrendRange)}
          ariaLabel="Trend range"
          className="mb-3"
        />
      )}
      {trend?.code === 'NOT_MIGRATED' ? (
        <EmptyState
          compact
          bare
          title="Trend history starts once the snapshot table is migrated"
          description="Run scripts/add-utilization-snapshots.ts; snapshots write nightly at 23:50."
        />
      ) : (
        <UtilizationTrend points={trend?.data ?? []} height={220} />
      )}
    </Panel>
  );
}

