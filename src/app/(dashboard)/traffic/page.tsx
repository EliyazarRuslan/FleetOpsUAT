'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useJobUpdate } from '@/hooks/useJobMutation';
import { todaySg } from '@/lib/sgTime';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';

// Leaflet touches `window` — client-only.
const TrafficLiveMap = dynamic(() => import('@/components/traffic/TrafficLiveMap'), {
  ssr: false,
  loading: () => (
    <div className="card flex h-[520px] items-center justify-center">
      <p className="text-sm text-neutral-400">Loading live traffic map…</p>
    </div>
  ),
});

interface DriverJob {
  id: string;
  title: string;
  jobType: string;
  status: string;
  priority: string;
  time: string;
  vehicle: string;
  replacement: string | null;
  driverType: string | null;
  branchCode: string | null;
}

interface Driver {
  name: string;
  totalJobs: number;
  completed: number;
  incentiveEarned: number;
  inProgress: number;
  pending: number;
  jobs: DriverJob[];
}

interface TrafficData {
  date: string;
  dateLabel: string;
  drivers: Driver[];
  unassigned: { id: string; title: string; jobType: string; status: string; vehicle: string }[];
  summary: { totalJobs: number; totalDrivers: number; unassignedCount: number; completedCount: number };
}

const STATUS_TONES: Record<string, StatusTone> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'info',
  COMPLETED: 'success',
  PENDING_QC: 'warning',
  CANCELLED: 'danger',
};

export default function TrafficPage() {
  const [date, setDate] = useState(todaySg);
  const updateJob = useJobUpdate();

  const { data, isPending, isError, error, refetch } = useQuery<{ success: boolean; data: TrafficData }>({
    queryKey: ['traffic', date],
    queryFn: async () => {
      const res = await fetch(`/api/traffic?date=${date}`);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error((err as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
      }
      let json: { success?: boolean; data?: TrafficData; error?: string } = {};
      try {
        json = await res.json();
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!json.success || !json.data) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      return json as { success: boolean; data: TrafficData };
    },
    refetchInterval: 30_000,
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const traffic = data?.data;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Traffic"
        title="Driver Assignment Board"
        description={
          traffic
            ? `${traffic.summary.totalDrivers} drivers • ${traffic.summary.totalJobs} jobs`
            : isError
              ? 'Couldn\u2019t load board'
              : 'Loading\u2026'
        }
        actions={
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Select date"
          />
        }
      />

      {/* Live Singapore traffic — LTA DataMall (congestion, incidents, cameras) */}
      <TrafficLiveMap />

      {/* Summary — render skeletons on first load so the page isn't spinner-dominant */}
      {traffic ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="card p-4 text-center">
            <p className="text-2xl font-semibold text-charcoal">{traffic.summary.totalJobs}</p>
            <p className="text-xs font-semibold uppercase text-neutral-400">Total Jobs</p>
          </div>
          <div className="card p-4 text-center">
            <p className="text-2xl font-semibold text-charcoal">{traffic.summary.totalDrivers}</p>
            <p className="text-xs font-semibold uppercase text-neutral-400">Active Drivers</p>
          </div>
          <div className="card p-4 text-center">
            <p className="text-2xl font-semibold text-emerald-600">{traffic.summary.completedCount}</p>
            <p className="text-xs font-semibold uppercase text-neutral-400">Completed</p>
          </div>
          <div className="card p-4 text-center">
            <p className={`text-2xl font-semibold ${traffic.summary.unassignedCount > 0 ? 'text-red-600' : 'text-neutral-400'}`}>
              {traffic.summary.unassignedCount}
            </p>
            <p className="text-xs font-semibold uppercase text-neutral-400">Unassigned</p>
          </div>
        </div>
      ) : isPending ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-hidden>
          {(['Total Jobs', 'Active Drivers', 'Completed', 'Unassigned'] as const).map((label) => (
            <div key={label} className="card p-4 text-center">
              <div className="mx-auto h-7 w-10 animate-pulse rounded bg-neutral-100" />
              <p className="mt-2 text-xs font-semibold uppercase text-neutral-400">{label}</p>
            </div>
          ))}
        </div>
      ) : null}

      {/* Unassigned alert */}
      {traffic && traffic.unassigned.length > 0 && (
        <div className="card border-red-200 bg-red-50/30 p-4">
          <p className="text-sm font-semibold text-red-700">{traffic.unassigned.length} unassigned jobs</p>
          <div className="mt-2 space-y-1">
            {traffic.unassigned.map((j) => (
              <div key={j.id} className="flex items-center gap-3 text-xs text-red-600">
                <span className="font-medium">{j.vehicle}</span>
                <span>{j.title}</span>
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs">{j.jobType.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Driver cards */}
      {isPending ? (
        <output className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading driver assignments">
          {[0, 1, 2, 3].map((i) => (
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key
            // Fixed-length 4-slot driver-card skeleton placeholders — positions are intrinsic, never reorder.
            <div key={i} className="card p-5" aria-hidden>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="size-10 animate-pulse rounded-full bg-neutral-100" />
                  <div className="space-y-2">
                    <div className="h-3 w-32 animate-pulse rounded bg-neutral-100" />
                    <div className="h-2.5 w-20 animate-pulse rounded bg-neutral-100" />
                  </div>
                </div>
                <div className="hidden gap-1.5 sm:flex">
                  <div className="h-5 w-14 animate-pulse rounded-full bg-neutral-100" />
                  <div className="h-5 w-14 animate-pulse rounded-full bg-neutral-100" />
                </div>
              </div>
              <div className="mt-3 h-1.5 animate-pulse rounded-full bg-neutral-100" />
              <div className="mt-3 space-y-1.5">
                {[0, 1, 2].map((r) => (
                  <div key={r} className="h-8 animate-pulse rounded-lg bg-neutral-50" />
                ))}
              </div>
            </div>
          ))}
        </output>
      ) : isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load traffic board"
          description={error instanceof Error ? error.message : 'The traffic service returned an error.'}
          action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
        />
      ) : !traffic || traffic.drivers.length === 0 ? (
        <EmptyState title="No driver assignments" description="No jobs scheduled for this date. Create jobs from the Command Center." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {traffic.drivers.map((driver) => {
            const completionPct = driver.totalJobs > 0 ? Math.round((driver.completed / driver.totalJobs) * 100) : 0;
            return (
              <div key={driver.name} className="card p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-full bg-charcoal text-sm font-semibold text-white">
                      {driver.name.charAt(0)}
                    </div>
                    <div>
                      <p className="font-semibold text-charcoal">{driver.name}</p>
                      <p className="text-xs text-neutral-500">
                        {driver.totalJobs} jobs • {completionPct}% done
                        {driver.incentiveEarned > 0 && <span className="ml-1 text-emerald-600 font-medium">${driver.incentiveEarned}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {driver.pending > 0 && <StatusBadge tone="neutral" size="sm">{driver.pending} pending</StatusBadge>}
                    {driver.inProgress > 0 && <StatusBadge tone="info" size="sm">{driver.inProgress} active</StatusBadge>}
                    {driver.completed > 0 && <StatusBadge tone="success" size="sm">{driver.completed} done</StatusBadge>}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mt-3 h-1.5 rounded-full bg-neutral-100">
                  <div className="h-1.5 w-full origin-left rounded-full bg-emerald-500 transition-transform" style={{ transform: `scaleX(${completionPct / 100})` }} />
                </div>

                {/* Job list */}
                <div className="mt-3 space-y-1.5">
                  {driver.jobs.map((j) => (
                    <div key={j.id} className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2">
                      <span className="text-xs font-medium text-neutral-500 w-12">{j.time}</span>
                      <span className="text-xs font-medium text-charcoal truncate flex-1">{j.vehicle}</span>
                      {j.driverType && (
                        <StatusBadge status={j.driverType} size="sm" />
                      )}
                      <StatusBadge tone="neutral" size="sm">{j.jobType.replace(/_/g, ' ')}</StatusBadge>
                      <StatusMenu
                        value={j.status}
                        trigger={
                          <StatusBadge tone={STATUS_TONES[j.status] ?? 'neutral'} size="sm">
                            {j.status.replace(/_/g, ' ')}
                          </StatusBadge>
                        }
                        options={
                          j.status === 'PENDING' ? [{ value: 'IN_PROGRESS', label: 'Start' }]
                          : j.status === 'IN_PROGRESS' ? [
                              { value: 'COMPLETED', label: 'Complete' },
                              { value: 'PENDING_QC', label: 'Send to QC' },
                            ]
                          : []
                        }
                        onSelect={(val) => updateJob.mutate({ jobId: j.id, payload: { status: val } })}
                        ariaLabel={`Job status: ${j.status}. Click to change.`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
