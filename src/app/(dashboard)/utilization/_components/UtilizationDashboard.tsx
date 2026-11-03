'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import StatStrip from '@/components/ui/stat/StatStrip';
import type { UtilizationReport } from '@/server/utilization';
import { ALL_PRODUCTS, kpiItems, type TrendRange } from './utilization.helpers';
import { displayReport } from './subgroupChart';
import { ConflictsBanner, DegradedSourceBanner, UnknownPlatesBanner } from './UtilizationBanners';
import { AdjustmentsPanel, CommittedPanel } from './UtilizationDrilldown';
import { FilterRow, RatesTable, SubgroupPanel, TrendPanel, type TrendResponse } from './UtilizationSections';

export default function UtilizationDashboard() {
  const [product, setProduct] = useState(ALL_PRODUCTS);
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
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as Partial<TrendResponse>;
        // "Not migrated" is a state the panel explains, not an error.
        if (err.code === 'NOT_MIGRATED') return { success: false, data: [], code: err.code };
        throw new Error(err.error || 'Failed to load trend');
      }
      return (await res.json()) as TrendResponse;
    },
    staleTime: 5 * 60_000,
  });

  const report = data?.data ? displayReport(data.data) : undefined;

  if (isLoading) {
    return <div className="flex items-center justify-center py-24"><Spinner /></div>;
  }
  if (isError || !report) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load the utilization report"
        description="The MX mirror may be unreachable."
        action={<Button variant="command" size="sm" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  return (
    <div className="space-y-5">
      <FilterRow
        products={report.products}
        product={product}
        onProduct={setProduct}
        source={report.source}
        asOf={report.asOf}
        isFetching={isFetching}
        onRefresh={() => refetch()}
      />

      <StatStrip items={kpiItems(report.totals)} />

      <DegradedSourceBanner report={report} />
      <ConflictsBanner conflicts={report.conflicts} />
      <UnknownPlatesBanner unknownPlates={report.unknownPlates} />

      <SubgroupPanel groups={report.groups} product={product} />

      {/* grid-cols-1 = minmax(0, 1fr): the panels shrink to the page instead of
          their table's min-content width overflowing it. */}
      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-2">
        <RatesTable groups={report.groups} totals={report.totals} product={product} />
        <TrendPanel trendDays={trendDays} onTrendDays={setTrendDays} trend={trend.data} />
      </div>

      <AdjustmentsPanel adjustments={report.adjustments} />
      <CommittedPanel committed={report.committed} />
    </div>
  );
}
