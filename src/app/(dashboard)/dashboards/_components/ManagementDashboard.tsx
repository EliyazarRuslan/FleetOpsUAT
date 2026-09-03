'use client';

import { useQuery } from '@tanstack/react-query';
import { LineChart, StatTile } from '@/components/charts';
import ExportButton from '@/components/ui/ExportButton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { formatCurrency } from '@/lib/utils';
import { useDashboardFilters } from './FilterContext';
import Panel from './Panel';
import SectionHeader from './SectionHeader';
import { deriveFigures, PERIOD_LABEL } from './management.helpers';
import {
  FinancialSection,
  IncentivesSection,
  ManagementError,
  ManagementSkeleton,
  PostureSection,
} from './ManagementSections';
import type { ApiResponse, ManagementPayload } from '@/server/dashboards/types';

const EXPORT_ITEMS = [{ type: 'management', label: 'management report' }];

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
    return <ManagementSkeleton />;
  }

  // ── Error — inline, non-destructive, retryable ──
  if (isError) {
    return <ManagementError error={error} onRetry={() => refetch()} />;
  }

  // ── Derived figures ──
  const { cost, vehicleStatus, jobStatus, incentives, billsValue } = data;
  const { jobsTotal, runRatePoints, billsOutstanding, incentivesSub, hasAnyData } = deriveFigures(data);
  const periodLabel = PERIOD_LABEL[period];

  // ── Fully empty window — distinct from error, offers the obvious next move ──
  if (!hasAnyData) {
    return (
      <EmptyState
        title="Nothing to report for this window"
        description="No jobs, cost, or billing activity matched the selected date range and branch. Widen the range or clear the branch filter to see more."
        action={<Button variant="command" onClick={() => refetch()}>Refresh</Button>}
      />
    );
  }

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
                <span className="hidden text-2xs font-medium text-neutral-400 sm:inline" aria-live="polite">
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
        <Panel title="Jobs created per period" hint={`${jobsTotal.toLocaleString()} total · bucketed ${periodLabel}`}>
          <LineChart points={runRatePoints} label="Jobs created over the selected period" valueSuffix="jobs" />
        </Panel>
      </section>

      <PostureSection vehicleStatus={vehicleStatus} jobStatus={jobStatus} />
      <FinancialSection billsValue={billsValue} billsOutstanding={billsOutstanding} cost={cost} />
      <IncentivesSection incentives={incentives} />
    </div>
  );
}
