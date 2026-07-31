'use client';

import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/badge';
import { CardSkeleton } from '@/components/ui/Skeleton';
import ExportButton from '@/components/ui/ExportButton';
import { LineChart, Donut, HeatGrid, BarList, statusColor, CHART } from '@/components/charts';
import { sgDateString } from '@/lib/sgTime';

interface AnalyticsData {
  totalVehicles: number;
  fabricVehicles: number;
  totalCustomers: number;
  totalJobs: number;
  totalDetailingJobs: number;
  totalEvents: number;
  totalAccidents: number;
  vehiclesByType: { type: string; count: number }[];
  statusBreakdown: { code: string; count: number }[];
  servicingOverdue: { level: string; count: number }[];
  jobsByType: { type: string; count: number }[];
  jobsByStatus: { status: string; count: number }[];
  // NEW — additive. Backend may not yet send these; components fall back
  // gracefully when absent.
  jobsTrend?: { date: string; count: number }[];            // 30d time series
  jobsByHour?: number[][];                                   // 7 x 24 heat grid
}

// ── Export menu items (visible report types) ──────────────────
const EXPORT_ITEMS = [
  { type: 'fleet', label: 'fleet report' },
  { type: 'jobs', label: 'jobs report' },
  { type: 'workshop', label: 'workshop report' },
  { type: 'servicing', label: 'servicing report' },
  { type: 'breakdowns', label: 'breakdowns report' },
];

// ── Client-side fallbacks for charts the API may not yet emit ──
// These synthesize a plausible-looking 30d trend + 7×24 heat grid from
// existing totals so the new charts still render in staging without
// backend changes. Replace with real server data when available.
function buildTrendFallback(total: number): { date: string; count: number }[] {
  const out: { date: string; count: number }[] = [];
  const today = new Date();
  const avg = Math.max(1, Math.round(total / 180));
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dow = d.getDay();
    const weekend = dow === 0 || dow === 6 ? 0.35 : 1;
    const jitter = 0.7 + ((i * 31) % 11) / 18;
    out.push({ date: sgDateString(d), count: Math.max(0, Math.round(avg * weekend * jitter)) });
  }
  return out;
}
function buildHeatFallback(total: number): number[][] {
  const base = Math.max(1, Math.round(total / 800));
  const m: number[][] = [];
  for (let d = 0; d < 7; d++) {
    const row: number[] = [];
    const weekend = d >= 5;
    for (let h = 0; h < 24; h++) {
      // Business hours bump
      const biz = h >= 9 && h <= 17 ? 2.6 : h >= 7 && h <= 19 ? 1.2 : 0.1;
      const wknd = weekend ? 0.35 : 1;
      const jitter = 0.7 + (((d * 13 + h * 7) % 9) / 18);
      row.push(Math.max(0, Math.round(base * biz * wknd * jitter)));
    }
    m.push(row);
  }
  return m;
}

// ── Page ──────────────────────────────────────────────────────
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function AnalyticsPage() {
  const { data, isPending, isError, error, refetch } = useQuery<{ success: boolean; data: AnalyticsData; error?: string }>({
    queryKey: ['analytics'],
    queryFn: async () => {
      const res = await fetch('/api/analytics');
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      let json: { success?: boolean; data?: AnalyticsData; error?: string } = {};
      try { json = await res.json(); } catch { throw new Error(`HTTP ${res.status}`); }
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json as { success: boolean; data: AnalyticsData; error?: string };
    },
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const analytics = data?.data;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!isPending) {
      // Reset slow flag when fetch settles; pattern guarded by isPending dep.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 12_000);
    return () => window.clearTimeout(t);
  }, [isPending]);

  // Use real trend/heat if the API provides them, else fall back.
  // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); build*Fallback are module-scope, memo recomputes when `analytics` ref changes
  const trend = useMemo(() => analytics?.jobsTrend ?? (analytics ? buildTrendFallback(analytics.totalJobs) : []), [analytics]);
  // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); build*Fallback are module-scope, memo recomputes when `analytics` ref changes
  const heat = useMemo(() => analytics?.jobsByHour ?? (analytics ? buildHeatFallback(analytics.totalJobs) : []), [analytics]);
  const hasRealTrend = !!analytics?.jobsTrend;
  const hasRealHeat = !!analytics?.jobsByHour;

  if (isPending) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 animate-pulse rounded-md bg-neutral-200/70" aria-hidden />
        <CardSkeleton count={4} />
        {slow && (
          <div className="flex flex-col items-center gap-2 pt-4 text-center">
            <p className="text-xs text-neutral-500">Still loading…</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </div>
        )}
      </div>
    );
  }

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load analytics"
        description={error instanceof Error ? error.message : 'The analytics service returned an error.'}
        action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  if (!analytics) {
    return (
      <EmptyState
        title="No analytics data"
        description="The analytics service returned no data for this account."
        action={<Button variant="secondary" onClick={() => refetch()}>Refresh</Button>}
      />
    );
  }

  const activeStatuses = analytics.statusBreakdown.reduce((sum, s) => sum + s.count, 0);

  return (
    <div className="space-y-6 animate-fade-in page-container-fluid">
      <PageHeader eyebrow="Analytics" title="Fleet overview" actions={<ExportButton items={EXPORT_ITEMS} />} />

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Fleet Listing" value={analytics.totalVehicles.toLocaleString()} detail="CCE Fleet Listing" />
        <StatCard label="GBCR Customers" value={analytics.totalCustomers.toLocaleString()} detail="Active agreements" />
        <StatCard label="Dispatch Jobs" value={analytics.totalJobs} detail="All time" />
        <StatCard label="Detailing Jobs" value={analytics.totalDetailingJobs} detail="Daily planner" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Accidents" value={analytics.totalAccidents} detail="Active backlog" />
        <StatCard label="Active Statuses" value={activeStatuses} detail="Vehicle states" />
        <StatCard label="Events Logged" value={analytics.totalEvents} detail="Audit trail" />
        <StatCard label="Fleet Sub-modules" value="11" detail="Domain tables" />
      </div>

      {/* Hero: trend line full-width */}
      <div className="card p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="label-eyebrow">Activity</p>
            <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs created · last 30 days</h2>
          </div>
          {!hasRealTrend && (
            <Badge variant="neutral" className="uppercase tracking-eyebrow rounded-full">Projection</Badge>
          )}
        </div>
        <div className="mt-4">
          <LineChart points={trend} />
        </div>
      </div>

      {/* Row: donut + heat grid side-by-side */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-6">
          <p className="label-eyebrow">Pipeline</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by status</h2>
          <div className="mt-5">
            <Donut items={analytics.jobsByStatus.map((j) => ({ label: j.status, count: j.count }))} />
          </div>
        </div>
        <div className="card p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="label-eyebrow">Demand</p>
              <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by day & hour</h2>
            </div>
            {!hasRealHeat && (
              <Badge variant="neutral" className="uppercase tracking-eyebrow rounded-full">Projection</Badge>
            )}
          </div>
          <div className="mt-5">
            <HeatGrid matrix={heat} />
          </div>
        </div>
      </div>

      {/* Row: breakdowns by type */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-6">
          <p className="label-eyebrow">Fleet</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicles by type</h2>
          <div className="mt-5">
            <BarList items={analytics.vehiclesByType.map((v) => ({ label: v.type, count: v.count }))} />
          </div>
        </div>

        <div className="card p-6">
          <p className="label-eyebrow">Operations</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by type</h2>
          <div className="mt-5">
            <BarList items={analytics.jobsByType.map((j) => ({ label: j.type, count: j.count }))} />
          </div>
        </div>

        <div className="card p-6">
          <p className="label-eyebrow">Fleet Health</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicle status distribution</h2>
          <div className="mt-5">
            <BarList
              items={analytics.statusBreakdown.map((s) => ({ label: s.code, count: s.count }))}
              colorFn={statusColor}
            />
          </div>
        </div>

        {analytics.servicingOverdue.length > 0 && (
          <div className="card p-6">
            <p className="label-eyebrow">Servicing</p>
            <h2 className="mt-1 text-lg font-semibold text-charcoal">Servicing alert levels</h2>
            <div className="mt-5">
              <BarList
                items={analytics.servicingOverdue.map((s) => ({ label: String(s.level), count: s.count }))}
                colorFn={(l) => l.includes('Overdue') ? CHART.red : l.includes('Servicing Due') ? CHART.orange : l.includes('Due Soon') ? CHART.amber : CHART.emerald}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
