'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useJobUpdate } from '@/hooks/useJobMutation';
import { todaySg } from '@/lib/sgTime';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import DriverBoard from './_components/DriverBoard';
import TrafficSummary from './_components/TrafficSummary';
import UnassignedAlert from './_components/UnassignedAlert';
import type { TrafficData } from './_components/types';

// Leaflet touches `window` — client-only.
const TrafficLiveMap = dynamic(() => import('@/components/traffic/TrafficLiveMap'), {
  ssr: false,
  loading: () => (
    <div className="card flex h-[520px] items-center justify-center">
      <p className="text-sm text-neutral-400">Loading live traffic map…</p>
    </div>
  ),
});

type TrafficResponse = { success: boolean; data: TrafficData };

function boardDescription(traffic: TrafficData | undefined, isError: boolean): string {
  if (traffic) return `${traffic.summary.totalDrivers} drivers • ${traffic.summary.totalJobs} jobs`;
  return isError ? 'Couldn’t load board' : 'Loading…';
}

async function fetchTraffic(date: string): Promise<TrafficResponse> {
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
  return json as TrafficResponse;
}

export default function TrafficPage() {
  const [date, setDate] = useState(todaySg);
  const updateJob = useJobUpdate();

  const { data, isPending, isError, error, refetch } = useQuery<TrafficResponse>({
    queryKey: ['traffic', date],
    queryFn: () => fetchTraffic(date),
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
        description={boardDescription(traffic, isError)}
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
      <TrafficSummary summary={traffic?.summary} isPending={isPending} />

      {/* Unassigned alert */}
      {traffic && <UnassignedAlert unassigned={traffic.unassigned} />}

      {/* Driver cards */}
      <DriverBoard
        traffic={traffic}
        isPending={isPending}
        isError={isError}
        error={error}
        onRetry={() => refetch()}
        onStatusChange={(jobId, status) => updateJob.mutate({ jobId, payload: { status } })}
      />
    </div>
  );
}
