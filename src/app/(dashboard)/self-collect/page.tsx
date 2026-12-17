'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import SelfCollectActions from '@/components/jobs/SelfCollectActions';
import { PlateCell } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import { statusLabel } from '@/lib/status/statusTone';
import Loading from './loading';

interface VehicleRef {
  vehicleNumber: string;
  model: string | null;
}

interface SelfCollectJob {
  id: string;
  title: string;
  jobType: string;
  status: string;
  priority: string;
  scheduledStartAt: string | null;
  isSelfCollect: boolean;
  selfCollectReadyAt: string | null;
  selfCollectedAt: string | null;
  assignedSalesExecId: number | null;
  openRentalAcceptedAt: string | null;
  sourceVehicle: VehicleRef | null;
  replacementVehicle: VehicleRef | null;
}

interface JobsResponse {
  success: boolean;
  data: SelfCollectJob[];
  error?: string;
}

async function fetchJobs(params: URLSearchParams): Promise<SelfCollectJob[]> {
  const res = await fetch(`/api/jobs?${params.toString()}`);
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error((err as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
  }
  let json: JobsResponse = { success: false, data: [] };
  try {
    json = (await res.json()) as JobsResponse;
  } catch {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!json.success) {
    throw new Error(json.error ?? `HTTP ${res.status}`);
  }
  return json.data;
}

export default function SelfCollectPage() {
  return <Suspense fallback={<Loading />}><SelfCollectList /></Suspense>;
}

function SelfCollectList() {
  const tab = useSearchParams().get('tab') ?? '';
  // The /api/jobs endpoint filters by a single (jobType, isSelfCollect) at a
  // time. Self-collect work shows up in two ways:
  //   1. jobs explicitly created as SELF_COLLECT_PREP, and
  //   2. any other job flipped into self-collect state via the ready action.
  // We fetch both, dedupe by id, and merge — cheap because page volume is low.
  const {
    data: prepData,
    isPending: prepIsPending,
    isError: prepIsError,
    error: prepError,
    refetch: prepRefetch,
  } = useQuery<SelfCollectJob[]>({
    queryKey: ['self-collect', 'prep'],
    queryFn: () => fetchJobs(new URLSearchParams({ jobType: 'SELF_COLLECT_PREP', limit: '100' })),
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });

  const {
    data: flaggedData,
    isPending: flaggedIsPending,
    isError: flaggedIsError,
    error: flaggedError,
    refetch: flaggedRefetch,
  } = useQuery<SelfCollectJob[]>({
    queryKey: ['self-collect', 'flagged'],
    queryFn: () => fetchJobs(new URLSearchParams({ isSelfCollect: '1', limit: '100' })),
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });

  const isPending = prepIsPending || flaggedIsPending;
  const isError = prepIsError || flaggedIsError;
  const error = prepError ?? flaggedError;

  const seen = new Set<string>();
  const merged: SelfCollectJob[] = [];
  for (const j of [...(prepData ?? []), ...(flaggedData ?? [])]) {
    if (seen.has(j.id)) continue;
    seen.add(j.id);
    merged.push(j);
  }
  merged.sort((a, b) => {
    const at = a.scheduledStartAt ? new Date(a.scheduledStartAt).getTime() : Number.MAX_SAFE_INTEGER;
    const bt = b.scheduledStartAt ? new Date(b.scheduledStartAt).getTime() : Number.MAX_SAFE_INTEGER;
    return at - bt;
  });

  const refetchAll = (): void => {
    void prepRefetch();
    void flaggedRefetch();
  };

  const readyCount = merged.filter(
    (j) => j.isSelfCollect && j.selfCollectReadyAt && !j.selfCollectedAt,
  ).length;
  const pickedCount = merged.filter((j) => j.selfCollectedAt).length;

  const columns: ResponsiveColumn<SelfCollectJob>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      cell: (j) => (
        <div>
          <PlateCell plate={j.sourceVehicle?.vehicleNumber ?? j.replacementVehicle?.vehicleNumber} className="block text-sm font-bold" />
          <div className="text-xs text-neutral-500">
            {j.sourceVehicle?.model ?? j.replacementVehicle?.model ?? j.title}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      cell: (j) => (
        <StatusBadge tone="neutral" size="sm">
          {statusLabel(j.jobType)}
        </StatusBadge>
      ),
      hideOnMd: true,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (j) => (
        <StatusBadge status={j.status} size="sm" />
      ),
    },
    {
      key: 'ready',
      header: 'Ready at',
      cell: (j) => (
        <span className="whitespace-nowrap text-xs tabular-nums text-neutral-500">
          {fmtDateTime(j.selfCollectReadyAt, '—')}
        </span>
      ),
      hideOnMd: true,
    },
    {
      key: 'scheduled',
      header: 'Scheduled',
      cell: (j) => (
        <span className="whitespace-nowrap text-xs tabular-nums text-neutral-500">
          {fmtDateTime(j.scheduledStartAt, '—')}
        </span>
      ),
      hideOnMd: true,
    },
    {
      key: 'actions',
      header: 'Action',
      alignClass: 'text-right',
      cell: (j) => (
        <div className="flex justify-end">
          <SelfCollectActions
            jobId={j.id}
            status={j.status}
            isSelfCollect={j.isSelfCollect}
            selfCollectReadyAt={j.selfCollectReadyAt}
            selfCollectedAt={j.selfCollectedAt}
            onChange={refetchAll}
          />
        </div>
      ),
    },
  ];

  const mobileCard = (j: SelfCollectJob): React.ReactNode => (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate whitespace-nowrap text-sm font-bold tabular-nums text-ink">
            {j.sourceVehicle?.vehicleNumber ?? j.replacementVehicle?.vehicleNumber ?? j.title}
          </p>
          <p className="mt-0.5 text-xs text-neutral-500 truncate">{j.title}</p>
          <p className="mt-0.5 text-xs text-neutral-500">
            Scheduled {fmtDateTime(j.scheduledStartAt, '—')}
          </p>
        </div>
        <StatusBadge status={j.status} size="sm" />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <StatusBadge tone="neutral" size="sm">
          {statusLabel(j.jobType)}
        </StatusBadge>
        <SelfCollectActions
          jobId={j.id}
          status={j.status}
          isSelfCollect={j.isSelfCollect}
          selfCollectReadyAt={j.selfCollectReadyAt}
          selfCollectedAt={j.selfCollectedAt}
          onChange={refetchAll}
        />
      </div>
    </div>
  );

  return (
    <Page>
      <PageHeader
        title="Self-Collect"
        description={
          isPending
            ? 'Loading…'
            : `${merged.length} jobs • ${readyCount} ready for collection • ${pickedCount} picked up`
        }
        actions={<ExportButton items={[{ type: 'self-collect', label: 'Self-collect jobs' }]} />}
      />

      {isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load self-collect jobs"
          description={error instanceof Error ? error.message : 'The jobs service returned an error.'}
          action={
            <Button variant="secondary" onClick={refetchAll}>
              Retry
            </Button>
          }
        />
      ) : (
        <ResponsiveTable<SelfCollectJob>
          data={merged}
          resetKey={tab}
          columns={columns}
          rowKey={(j) => j.id}
          mobileCard={mobileCard}
          loading={isPending}
          emptyTitle="No self-collect jobs"
          variant="list"
        />
      )}
    </Page>
  );
}
