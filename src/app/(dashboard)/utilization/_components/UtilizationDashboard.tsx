'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import StatTile from '@/components/charts/StatTile';
import GroupedBar from '@/components/charts/GroupedBar';
import Spinner from '@/components/ui/spinner';
import { CHART } from '@/components/charts/chart-tokens';
import type { UtilizationReport } from '@/server/utilization';
import { buildSubgroupRows, type TrendRange } from './utilization.helpers';
import {
  AdjustmentsPanel,
  CommittedPanel,
  ConflictsBanner,
  DegradedSourceBanner,
  FilterRow,
  Panel,
  RatesTable,
  TrendPanel,
  UnknownPlatesBanner,
  type TrendResponse,
} from './UtilizationSections';

export default function UtilizationDashboard() {
  const [product, setProduct] = useState('ALL');
  const [trendDays, setTrendDays] = useState<TrendRange>(30);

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

  const trend = useQuery<TrendResponse>({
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
      <div className="card border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/60 p-5 text-sm text-[var(--status-danger-fg)]">
        Failed to load the utilization report (MX mirror may be unreachable).{' '}
        <button type="button" onClick={() => refetch()} className="interactive font-semibold underline underline-offset-2">Retry</button>
      </div>
    );
  }

  const t = report.totals;
  const uplift = parseFloat((t.combinedRate - t.mxRate).toFixed(1));
  const foOut = t.foReplacement + t.foShortTerm;
  const subgroupRows = buildSubgroupRows(report.groups, product);

  return (
    <div className="space-y-4">
      <FilterRow
        products={report.products}
        product={product}
        onProduct={setProduct}
        source={report.source}
        asOf={report.asOf}
        isFetching={isFetching}
        onRefresh={() => refetch()}
      />

      {/* KPI row */}
      <div className="signature-stats grid grid-cols-2 gap-3 lg:grid-cols-5">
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

      <DegradedSourceBanner report={report} />
      <ConflictsBanner conflicts={report.conflicts} />
      <UnknownPlatesBanner unknownPlates={report.unknownPlates} />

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
        <RatesTable groups={report.groups} totals={t} product={product} foOut={foOut} />
        <TrendPanel trendDays={trendDays} onTrendDays={setTrendDays} trend={trend.data} />
      </div>

      <AdjustmentsPanel adjustments={report.adjustments} />
      <CommittedPanel committed={report.committed} />
    </div>
  );
}
