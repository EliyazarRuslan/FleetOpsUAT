'use client';

import { useQuery } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Spinner from '@/components/ui/spinner';
import CompletedJobDetailSections from './CompletedJobDetailSections';
import { detailPhase, type DetailPhase } from './completedJobDetail.format';
import type { DetailData, DetailResponse, JobDetail } from './completedJobDetail.types';

/* ----------------------------------------------------------------------------
 * Read-only detail modal for a completed job. Mirrors the Command Center field
 * set (Job / Customer), shows the claim submission, and a newest-first runner
 * check-in / completion timeline. No edit controls — view + Close only.
 * -------------------------------------------------------------------------- */

interface Props {
  jobId: string | null;
  onClose: () => void;
}

function DetailHeader({ data, job }: { data: DetailData | undefined; job: JobDetail | undefined }) {
  return (
    <div>
      <p className="text-2xs font-semibold uppercase tracking-eyebrow text-neutral-400">
        Completed Job
      </p>
      <h2 className="font-display text-lg font-bold tracking-tight text-ink">
        {job?.vehicleNumber ?? 'Job detail'}
        {data?.source === 'RECOVERY' && (
          <span className="ml-2 rounded-full bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-[var(--status-warning-fg)] align-middle">
            Recovery
          </span>
        )}
      </h2>
      {job?.vehicleModel && <p className="text-xs text-neutral-500">{job.vehicleModel}</p>}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="flex items-center justify-center py-16">
      <Spinner size="md" />
      <span className="ml-3 text-sm text-neutral-500">Loading…</span>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-lg border border-[var(--color-danger)]/30 bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-fg)]">
      {message}
      <button
        type="button"
        onClick={onRetry}
        className="interactive ml-2 rounded-sm border border-[var(--color-danger)]/40 bg-surface-raised px-2 py-0.5 text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-surface-raised/80"
      >
        Retry
      </button>
    </div>
  );
}

function DetailBody({
  phase,
  data,
  errorMessage,
  onRetry,
}: {
  phase: DetailPhase;
  data: DetailData | undefined;
  errorMessage: string;
  onRetry: () => void;
}) {
  if (phase === 'loading') return <LoadingState />;
  if (phase === 'error') return <ErrorState message={errorMessage} onRetry={onRetry} />;
  if (!data || !data.job) return null;
  return <CompletedJobDetailSections data={data} job={data.job} />;
}

export default function CompletedJobDetailModal({ jobId, onClose }: Props) {
  const {
    data: queryData,
    isLoading,
    isError,
    refetch,
  } = useQuery<DetailResponse>({
    queryKey: ['completed-detail', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/completed/${jobId}`);
      if (!res.ok) throw new Error('Failed to load job detail');
      return res.json();
    },
    enabled: jobId !== null,
    staleTime: 30_000,
  });

  const data = queryData?.success ? queryData.data : undefined;
  const job = data?.job;

  return (
    <Dialog
      isOpen={jobId !== null}
      onClose={onClose}
      variant="drawer-right"
      size="lg"
      ariaLabel="Completed job detail"
      header={<DetailHeader data={data} job={job} />}
    >
      <div className="px-6 py-5 space-y-6">
        <DetailBody
          phase={detailPhase(isLoading, isError, queryData)}
          data={data}
          errorMessage={queryData?.error ?? 'Could not load job detail.'}
          onRetry={() => refetch()}
        />
      </div>
    </Dialog>
  );
}
