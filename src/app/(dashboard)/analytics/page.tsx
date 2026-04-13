'use client';

import { useQuery } from '@tanstack/react-query';

interface AnalyticsData {
  totalVehicles: number;
  vehiclesByType: { type: string; count: number }[];
  jobsByType: { type: string; count: number }[];
  jobsByStatus: { status: string; count: number }[];
  statusBreakdown: { code: string; count: number }[];
  totalEvents: number;
}

function StatCard({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return (
    <div className="rounded-2xl border border-neutral-100 bg-white p-5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-charcoal">{typeof value === 'number' ? value.toLocaleString() : value}</p>
      {detail && <p className="mt-1 text-xs text-neutral-500">{detail}</p>}
    </div>
  );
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
  const { data, isLoading } = useQuery<{ success: boolean; data: AnalyticsData }>({
    queryKey: ['analytics'],
    queryFn: async () => {
      const res = await fetch('/api/analytics');
      return res.json();
    },
  });

  const analytics = data?.data;

  if (isLoading || !analytics) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
      </div>
    );
  }

  const totalJobs = analytics.jobsByStatus.reduce((sum, j) => sum + j.count, 0);
  const activeStatuses = analytics.statusBreakdown.reduce((sum, s) => sum + s.count, 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Analytics</p>
          <h1 className="mt-1 text-2xl font-semibold text-charcoal">Fleet overview</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {['fleet', 'jobs', 'workshop', 'servicing', 'breakdowns'].map((type) => (
            <a
              key={type}
              href={`/api/export/${type}`}
              className="inline-flex min-h-[40px] items-center rounded-lg border border-neutral-200 px-3 py-2 text-xs font-medium text-charcoal hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal capitalize"
            >
              Export {type}
            </a>
          ))}
        </div>
      </div>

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
