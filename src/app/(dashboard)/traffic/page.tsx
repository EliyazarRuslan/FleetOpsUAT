'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useJobUpdate } from '@/hooks/useJobMutation';
import { todaySg } from '@/lib/sgTime';
import Page from '@/components/ui/Page';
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
    <div className="card flex h-[566px] items-center justify-center">
      <p className="text-sm text-neutral-400">Loading live traffic map…</p>
    </div>
  ),
});

type TrafficResponse = { success: boolean; data: TrafficData };

function boardDescription(traffic: TrafficData | undefined, isError: boolean): string {
  if (traffic) return `${traffic.summary.totalDrivers} drivers · ${traffic.summary.totalJobs} jobs`;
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
    <Page>
      <PageHeader
        title="Traffic"
        description={boardDescription(traffic, isError)}
        actions={
          <label className="flex items-center gap-2 text-sm text-neutral-600">
            Date
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        }
      />

      <TrafficSummary summary={traffic?.summary} isPending={isPending} />

      {/* Map first; driver assignments sit beside it on wide screens and below it otherwise. */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
        <TrafficLiveMap />
        <section aria-labelledby="driver-assignments-heading" className="min-w-0 space-y-3">
          <h2 id="driver-assignments-heading" className="section-title">Driver assignments</h2>
          {traffic && <UnassignedAlert unassigned={traffic.unassigned} />}
          <DriverBoard
            traffic={traffic}
            isPending={isPending}
            isError={isError}
            error={error}
            onRetry={() => refetch()}
            onStatusChange={(jobId, status) => updateJob.mutate({ jobId, payload: { status } })}
          />
        </section>
      </div>
    </Page>
  );
}
