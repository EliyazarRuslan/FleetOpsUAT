'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import Spinner from '@/components/ui/spinner';
import JobDetailExpanded from './JobDetailExpanded';
import { slotLabelOf } from '../_lib/constants';
import type { JobDetailResponse, SendTarget } from '../_lib/types';

interface JobDetailPanelProps {
  /** Detailing job the case was replicated from. */
  jobId: string;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
}

/**
 * Fetches a detailing job by id and renders the board's full detail panel for
 * it. Used by case surfaces that hold no job of their own — the planner's
 * breakdown table and the recoveries case table — so an expanded case shows
 * exactly what a slot row expands to.
 */
export default function JobDetailPanel({ jobId, handleSave, setSendTarget }: JobDetailPanelProps) {
  const { data, isLoading, isError, isFetching, refetch } = useQuery<JobDetailResponse>({
    queryKey: ['detailing-job', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center border-t border-neutral-200 bg-surface-raised px-4 py-4">
        <Spinner size="sm" className="size-5" />
      </div>
    );
  }

  if (isError || !data?.data) {
    return (
      <div className="border-t border-neutral-200 bg-surface-raised px-4 py-3 text-center text-xs">
        <span className="text-[var(--status-danger-fg)]">Failed to load job details</span>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className={cn('interactive touch-hit ml-2 font-semibold text-ink underline underline-offset-2 hover:text-neutral-700', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
        >
          {isFetching ? 'Retrying…' : 'Retry'}
        </button>
      </div>
    );
  }

  const { job, jobDate, timeSlot } = data.data;
  return (
    // Remount on a reschedule so the panel's date/slot drafts reseed from the
    // job's new position instead of holding the pre-move values.
    <JobDetailExpanded
      key={`${jobDate}-${timeSlot}`}
      job={job}
      date={jobDate}
      slotKey={timeSlot}
      slotLabel={slotLabelOf(timeSlot)}
      handleSave={handleSave}
      setSendTarget={setSendTarget}
    />
  );
}
