'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AreaTrend,
  BarList,
  Donut,
  Leaderboard,
  LineChart,
  StatTile,
  statusColor,
} from '@/components/charts';
import ExportButton from '@/components/ui/ExportButton';
import Spinner from '@/components/ui/spinner';
import { formatCurrency } from '@/lib/utils';
import { useDashboardFilters } from '../_components/FilterContext';
import type {
  ApiResponse,
  TrafficRecoveryPayload,
} from '@/server/dashboards/types';

// ── Section header — eyebrow + title for editorial hierarchy ──────────────
// Mirrors FleetDashboard's SectionHeader so the dashboards share one rhythm.
function SectionHeader({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600">
          {eyebrow}
        </p>
        <h2 className="mt-0.5 text-lg font-bold text-charcoal">{title}</h2>
      </div>
      {action}
    </div>
  );
}

// ── Panel — bordered white surface with optional caption ──────────────────
function Panel({
  title,
  hint,
  className,
  children,
}: {
  title: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`rounded-xl border border-neutral-200 bg-white p-4 ${className ?? ''}`}>
      <p className="mb-3 text-xs font-semibold text-charcoal">
        {title}
        {hint && <span className="ml-1.5 font-normal text-neutral-400">· {hint}</span>}
      </p>
      {children}
    </section>
  );
}

const EXPORT_ITEMS = [
  { type: 'traffic-productivity', label: 'driver productivity' },
  { type: 'recovery', label: 'recovery report' },
];

// ── Recovery resolution → semantic accent for the hero figure ─────────────
function recoveryAccent(hrs: number): 'green' | 'amber' | 'red' {
  if (hrs <= 0) return 'green';
  if (hrs <= 12) return 'green';
  if (hrs <= 24) return 'amber';
  return 'red';
}

async function fetchPayload(
  qs: string,
): Promise<ApiResponse<TrafficRecoveryPayload>> {
  const res = await fetch(`/api/dashboards/traffic-recovery?${qs}`);
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return res.json();
}

export default function TrafficRecoveryDashboard() {
  const { filters } = useDashboardFilters();
  const { from, to, period, branch } = filters;

  // Stable query-string for both the fetch and the cache key.
  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('period', period);
    if (branch) params.set('branch', branch);
    return params.toString();
  }, [from, to, period, branch]);

  const { data, isLoading, isError, error } = useQuery<
    ApiResponse<TrafficRecoveryPayload>
  >({
    queryKey: ['dash-traffic-recovery', filters],
    queryFn: () => fetchPayload(queryString),
    staleTime: 30_000,
  });

  const payload = data?.success ? data.data : undefined;

  // ── Derive view models (immutably) before any early return so hook order
  // stays stable across loading / error / ready states. ────────────────────
  const volumeSeries = useMemo(
    () =>
      (payload?.volumeTrend ?? []).map((b) => ({
        date: b.bucket,
        values: { jobs: b.count },
      })),
    [payload?.volumeTrend],
  );

  const movementPoints = useMemo(
    () =>
      (payload?.movementTrend ?? []).map((b) => ({
        date: b.bucket,
        count: b.count,
      })),
    [payload?.movementTrend],
  );

  const driverRows = useMemo(
    () =>
      (payload?.drivers ?? [])
        .toSorted((a, b) => b.jobs - a.jobs)
        .slice(0, 10)
        .map((d) => ({
          name: d.name,
          value: d.jobs,
          sub: `${d.completed} done · ${formatCurrency(d.earned)}`,
        })),
    [payload?.drivers],
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spinner size="md" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-red-100 bg-red-50/40 p-8 text-center text-sm text-red-600">
        Failed to load traffic &amp; recovery dashboard
        {error instanceof Error ? <span className="mt-1 block text-xs text-red-400">{error.message}</span> : null}
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-500">
        {data.error ?? 'No traffic & recovery data available for this period.'}
      </div>
    );
  }

  const {
    drivers,
    recoveryByStatus,
    recoveryByType,
    avgRecoveryHrs,
    jobStatus,
    pendingNew,
  } = payload;

  const totalJobs = drivers.reduce((s, d) => s + d.jobs, 0);
  const totalEarned = drivers.reduce((s, d) => s + d.earned, 0);

  return (
    <div className="space-y-8 bg-[var(--color-muted-bg,#fafaf9)] p-4 md:p-6">
      {/* ── Hero band: top-line traffic & recovery vitals ── */}
      <section className="space-y-3">
        <SectionHeader
          eyebrow="Traffic & Recovery"
          title="Operations Pulse"
          action={<ExportButton items={EXPORT_ITEMS} />}
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            label="Avg Recovery"
            value={`${avgRecoveryHrs}h`}
            sub="report → resolved"
            accent={recoveryAccent(avgRecoveryHrs)}
          />
          <StatTile
            label="Pending Jobs"
            value={pendingNew.pending}
            sub="awaiting dispatch"
            accent={pendingNew.pending > 0 ? 'amber' : 'green'}
          />
          <StatTile
            label="New Jobs"
            value={pendingNew.new}
            sub="created last 24h"
            accent="charcoal"
          />
          <StatTile
            label="Active Drivers"
            value={drivers.length}
            sub={`${totalJobs.toLocaleString()} jobs in range`}
            accent="charcoal"
          />
        </div>
      </section>

      {/* ── Volume trend + driver leaderboard (editorial 5:7 split) ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Throughput" title="Job Volume & Driver Productivity" />
        <div className="grid gap-4 lg:grid-cols-12">
          <Panel
            title="Job Volume"
            hint={`per ${period}`}
            className="lg:col-span-5"
          >
            <AreaTrend
              series={volumeSeries}
              keys={[{ key: 'jobs', label: 'Jobs', color: 'var(--color-primary-dark)' }]}
              period={period}
              height={220}
            />
          </Panel>
          <Panel
            title="Top Drivers"
            hint="ranked by jobs handled"
            className="lg:col-span-7"
          >
            {driverRows.length > 0 ? (
              <>
                <Leaderboard rows={driverRows} valueLabel="jobs" />
                <p className="mt-4 border-t border-neutral-100 pt-3 text-xs text-neutral-500">
                  {totalEarned > 0 && (
                    <>
                      <span className="font-semibold text-charcoal">
                        {formatCurrency(totalEarned)}
                      </span>{' '}
                      earned across {drivers.length} drivers
                    </>
                  )}
                </p>
              </>
            ) : (
              <div className="px-4 py-8 text-center text-xs text-neutral-400">
                No driver activity in this period
              </div>
            )}
          </Panel>
        </div>
      </section>

      {/* ── Recovery breakdown: status donut + type bar list ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Recovery" title="Breakdown Recovery Mix" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Recovery by Status">
            {recoveryByStatus.length > 0 ? (
              <Donut items={recoveryByStatus} colorFn={statusColor} centerLabel="CASES" />
            ) : (
              <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">
                No recovery cases
              </div>
            )}
          </Panel>
          <Panel title="Recovery by Type" hint="incident · urgency">
            {recoveryByType.length > 0 ? (
              <BarList items={recoveryByType} />
            ) : (
              <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">
                No recovery cases
              </div>
            )}
          </Panel>
        </div>
      </section>

      {/* ── Job status mix + vehicle movement trend ── */}
      <section className="space-y-3">
        <SectionHeader eyebrow="Fleet Activity" title="Job Status & Vehicle Movement" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Jobs by Status">
            {jobStatus.length > 0 ? (
              <Donut items={jobStatus} colorFn={statusColor} centerLabel="JOBS" />
            ) : (
              <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">
                No jobs in this period
              </div>
            )}
          </Panel>
          <Panel title="Vehicle Movement" hint={`per ${period}`}>
            <LineChart
              points={movementPoints}
              height={220}
              label="Vehicle status refreshes over the period"
              valueSuffix="moves"
            />
          </Panel>
        </div>
      </section>
    </div>
  );
}
