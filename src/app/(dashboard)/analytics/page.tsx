'use client';

import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CardSkeleton } from '@/components/ui/Skeleton';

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

const EXPORT_TYPES = ['fleet', 'jobs', 'workshop', 'servicing', 'breakdowns'] as const;

function ExportDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50 select-none transition-colors"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
        </svg>
        Export
        <svg className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <ul role="menu" className="absolute right-0 top-full z-50 mt-1 w-56 rounded-xl border border-neutral-200 bg-white py-1 shadow-lg">
          {EXPORT_TYPES.map((type) => (
            <li key={type} role="menuitem">
              <a
                href={`/api/export/${type}`}
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-50 capitalize transition-colors"
              >
                <svg className="h-4 w-4 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                {type} report
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AnalyticsPage() {
  const { data, isPending, isError, error, refetch } = useQuery<{ success: boolean; data: AnalyticsData; error?: string }>({
    queryKey: ['analytics'],
    queryFn: async () => {
      const res = await fetch('/api/analytics');
      let json: { success?: boolean; data?: AnalyticsData; error?: string } = {};
      try {
        json = await res.json();
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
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
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 12_000);
    return () => window.clearTimeout(t);
  }, [isPending]);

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
    <div className="space-y-6 animate-fade-in page-container">
      <PageHeader
        eyebrow="Analytics"
        title="Fleet overview"
        actions={<ExportDropdown />}
      />

      {/* KPI rows */}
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

      {/* Charts row */}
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
          <p className="label-eyebrow">Pipeline</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Jobs by status</h2>
          <div className="mt-5">
            <BarList
              items={analytics.jobsByStatus.map((j) => ({ label: j.status, count: j.count }))}
              colorFn={jobStatusColor}
            />
          </div>
        </div>

        <div className="card p-6">
          <p className="label-eyebrow">Fleet Health</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">Vehicle status distribution</h2>
          <div className="mt-5">
            <BarList
              items={analytics.statusBreakdown.map((s) => ({ label: s.code, count: s.count }))}
              colorFn={vehicleStatusColor}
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
                colorFn={(l) => l.includes('Overdue') ? 'bg-red-500' : l.includes('Servicing Due') ? 'bg-orange-500' : l.includes('Due Soon') ? 'bg-amber-400' : 'bg-emerald-500'}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
