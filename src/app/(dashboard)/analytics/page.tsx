'use client';

import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';

interface AnalyticsData {
  totalVehicles: number;
  vehiclesByType: { type: string; count: number }[];
  jobsByType: { type: string; count: number }[];
  jobsByStatus: { status: string; count: number }[];
  statusBreakdown: { code: string; count: number }[];
  totalEvents: number;
}

function BarList({ items, colorFn }: { items: { label: string; count: number }[]; colorFn?: (label: string) => string }) {
  const max = Math.max(...items.map((i) => i.count), 1);
  return (
    <div className="space-y-2.5">
      {items.map((item) => (
        <div key={item.label}>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-charcoal">{item.label.replace(/_/g, ' ')}</span>
            <span className="text-neutral-500">{item.count}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-neutral-100">
            <div
              className={`h-2 rounded-full ${colorFn?.(item.label) ?? 'bg-charcoal'}`}
              style={{ width: `${(item.count / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function jobStatusColor(status: string): string {
  if (status === 'COMPLETED') return 'bg-emerald-500';
  if (status === 'PENDING_QC') return 'bg-amber-500';
  if (status === 'IN_PROGRESS') return 'bg-sky-500';
  if (status === 'CANCELLED') return 'bg-red-400';
  return 'bg-neutral-400';
}

function vehicleStatusColor(code: string): string {
  if (code === 'AVAILABLE') return 'bg-emerald-500';
  if (code === 'REPLACEMENT_OUT') return 'bg-amber-500';
  if (code === 'WORKSHOP') return 'bg-red-400';
  if (code === 'PENDING_CLOSE') return 'bg-orange-400';
  return 'bg-neutral-400';
}

export default function AnalyticsPage() {
  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: AnalyticsData; error?: string }>({
    queryKey: ['analytics'],
    queryFn: async () => {
      const res = await fetch('/api/analytics');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
    retry: 1,
  });

  const analytics = data?.data;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20" aria-live="polite" aria-busy="true">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
      </div>
    );
  }

  if (isError || !analytics) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load analytics"
        description={error instanceof Error ? error.message : 'The analytics service returned an error.'}
        action={
          <button
            onClick={() => refetch()}
            className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50"
          >
            Retry
          </button>
        }
      />
    );
  }

  const totalJobs = analytics.jobsByStatus.reduce((sum, j) => sum + j.count, 0);
  const activeStatuses = analytics.statusBreakdown.reduce((sum, s) => sum + s.count, 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        eyebrow="Analytics"
        title="Fleet overview"
        actions={
          <>
            {['fleet', 'jobs', 'workshop', 'servicing', 'breakdowns'].map((type) => (
              <a
                key={type}
                href={`/api/export/${type}`}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-neutral-200 px-3 py-2 text-xs font-medium text-charcoal hover:bg-neutral-50 capitalize"
              >
                Export {type}
              </a>
            ))}
          </>
        }
      />

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Vehicles" value={analytics.totalVehicles} detail="Across all sources" />
        <StatCard label="Total Jobs" value={totalJobs} detail="All time" />
        <StatCard label="Active Statuses" value={activeStatuses} detail="Current vehicle states" />
        <StatCard label="Events Logged" value={analytics.totalEvents} detail="Audit trail entries" />
      </div>

      {/* Charts row */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Fleet</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicles by type</h2>
          <div className="mt-5">
            <BarList items={analytics.vehiclesByType.map((v) => ({ label: v.type, count: v.count }))} />
          </div>
        </div>

        <div className="card p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Operations</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by type</h2>
          <div className="mt-5">
            <BarList items={analytics.jobsByType.map((j) => ({ label: j.type, count: j.count }))} />
          </div>
        </div>

        <div className="card p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Pipeline</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by status</h2>
          <div className="mt-5">
            <BarList
              items={analytics.jobsByStatus.map((j) => ({ label: j.status, count: j.count }))}
              colorFn={jobStatusColor}
            />
          </div>
        </div>

        <div className="card p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Fleet Health</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicle status distribution</h2>
          <div className="mt-5">
            <BarList
              items={analytics.statusBreakdown.map((s) => ({ label: s.code, count: s.count }))}
              colorFn={vehicleStatusColor}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
