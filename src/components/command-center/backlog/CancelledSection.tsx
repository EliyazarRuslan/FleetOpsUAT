'use client';

import { useState } from 'react';
import { RowActions } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import ListPager from '../ListPager';
import BacklogSectionShell from './BacklogSectionShell';
import { useCollapsible } from './useCollapsible';
import { pageWindow } from './backlogAge';

/** A job taken off the board. Reopenable, but carries no live schedule. */
export interface CancelledBacklogJob {
  id: string;
  vehicleNumber: string | null;
  company: string | null;
  jobScope: string | null;
  /** The job's own remarks — shown only when no cancellation reason exists (pre-dialog cancels). */
  remarks: string | null;
  /** Reason the CCE gave in the Cancel dialog (JOB_CANCELLED history row). */
  cancelledReason?: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
}

interface RowProps {
  job: CancelledBacklogJob;
  onJobClick?: (jobId: string) => void;
  onReopen?: (jobId: string) => void;
  canReopen: boolean;
  reopening: boolean;
  /** Email / code → display name (the API returns the canceller's email). */
  personName: (value: string | null | undefined) => string;
}

function Line({ text, prefix = '' }: { text: string | null | undefined; prefix?: string }) {
  if (!text) return null;
  return <p className="mt-0.5 truncate text-xs text-neutral-500" title={text}>{prefix}{text}</p>;
}

function CancelledJobRow({ job, onJobClick, onReopen, canReopen, reopening, personName }: RowProps) {
  const byLine = [job.cancelledBy ? `Cancelled by ${personName(job.cancelledBy)}` : 'Cancelled', fmtDateTime(job.cancelledAt)].filter(Boolean).join(' · ');
  const open = () => onJobClick?.(job.id);
  return (
    <li>
      <div className="flex items-start gap-2 px-4 py-2">
        <div
          role="button"
          tabIndex={0}
          onClick={open}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
          aria-label={`${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}, cancelled`}
          className="interactive min-w-0 flex-1 cursor-pointer rounded-md text-left hover:bg-neutral-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          <p className="whitespace-nowrap text-sm font-medium tabular-nums text-neutral-600">{job.vehicleNumber || '—'}</p>
          <p className="truncate text-xs text-neutral-500" title={job.company ?? undefined}>{job.company || '—'}</p>
          <Line text={job.jobScope} />
          <Line text={byLine} />
          {job.cancelledReason ? <Line text={job.cancelledReason} prefix="Reason: " /> : <Line text={job.remarks} prefix="Remarks: " />}
        </div>
        <RowActions
          ariaLabel={`Actions for cancelled job ${job.vehicleNumber || ''}`}
          primary={{ label: reopening ? 'Reopening…' : 'Reopen', onClick: () => onReopen?.(job.id), disabled: !canReopen || reopening }}
        />
      </div>
    </li>
  );
}

/** Cancelled — an inert archive (starts collapsed); each row can be reopened to the Wait List. */
export default function CancelledSection({ jobs, onJobClick, onReopen, canReopen, reopeningId, openSignal = 0 }: {
  jobs: CancelledBacklogJob[];
  onJobClick?: (jobId: string) => void;
  onReopen?: (jobId: string) => void;
  canReopen: boolean;
  reopeningId: string | null;
  openSignal?: number;
}) {
  const { collapsed, toggle } = useCollapsible(true, openSignal);
  const people = usePeopleDirectory();
  const [page, setPage] = useState(0);
  const { pageCount, current, start, visible } = pageWindow(jobs, page);
  return (
    <BacklogSectionShell
      id="backlog-cancelled"
      title="Cancelled"
      subtitle="Reopen sends the job back to the Wait List"
      count={jobs.length}
      collapsed={collapsed}
      onToggle={toggle}
      empty={jobs.length === 0 ? 'No cancelled jobs in this window' : null}
    >
      <ul className="divide-y divide-neutral-100">
        {visible.map((j) => (
          <CancelledJobRow key={j.id} job={j} onJobClick={onJobClick} onReopen={onReopen} canReopen={canReopen} reopening={reopeningId === j.id} personName={people.name} />
        ))}
      </ul>
      <ListPager page={current} pageCount={pageCount} rangeStart={start + 1} rangeEnd={start + visible.length} total={jobs.length} onPage={setPage} label="cancelled jobs" />
    </BacklogSectionShell>
  );
}
