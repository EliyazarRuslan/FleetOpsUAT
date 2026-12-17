'use client';

import { useState } from 'react';
import { RowActions, RowOpenButton, rowClickProps } from '@/components/ui/table';
import SearchInput from '@/components/ui/SearchInput';
import { DateField } from '@/components/ui/form/DateField';
import { fmtDateTime } from '@/lib/format/date';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import ListPager from '../ListPager';
import BacklogSectionShell from './BacklogSectionShell';
import { useCollapsible } from './useCollapsible';
import { pageWindow } from './backlogAge';
import { filterCancelled, type CancelledFilter } from './backlogFilters';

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
  /** Stored actor (email or name snapshot) from the audit trail. */
  cancelledBy: string | null;
  /** The canceller's current display name, resolved by the API. */
  cancelledByName?: string | null;
  cancelledAt: string | null;
}

interface RowProps {
  job: CancelledBacklogJob;
  onOpen?: (jobId: string) => void;
  onReopen?: (jobId: string) => void;
  canReopen: boolean;
  reopening: boolean;
  /** Email / code → display name, for rows the API could not resolve. */
  personName: (value: string | null | undefined) => string;
}

const NO_FILTER: CancelledFilter = { query: '', from: '', to: '' };

function Line({ text, prefix = '' }: { text: string | null | undefined; prefix?: string }) {
  if (!text) return null;
  return <p className="mt-0.5 truncate text-xs text-neutral-500" title={text}>{prefix}{text}</p>;
}

function byLineOf(job: CancelledBacklogJob, personName: RowProps['personName']): string {
  const who = job.cancelledByName || (job.cancelledBy ? personName(job.cancelledBy) : '');
  return [who ? `Cancelled by ${who}` : 'Cancelled', fmtDateTime(job.cancelledAt)].filter(Boolean).join(' · ');
}

function CancelledJobRow({ job, onOpen, onReopen, canReopen, reopening, personName }: RowProps) {
  const open = () => onOpen?.(job.id);
  const label = `${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}, cancelled`;
  return (
    <li>
      <div {...rowClickProps(open)} className="flex cursor-pointer items-start gap-2 px-4 py-2 hover:bg-neutral-50/70">
        <div className="min-w-0 flex-1">
          <RowOpenButton onOpen={open} label={label}>
            <span className="whitespace-nowrap text-sm font-medium tabular-nums text-neutral-600">{job.vehicleNumber || '—'}</span>
          </RowOpenButton>
          <p className="truncate text-xs text-neutral-500" title={job.company ?? undefined}>{job.company || '—'}</p>
          <Line text={job.jobScope} />
          <Line text={byLineOf(job, personName)} />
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

function CancelledFilters({ filter, onChange }: { filter: CancelledFilter; onChange: (f: CancelledFilter) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 border-b border-[var(--color-warm-border)] px-4 py-2">
      <SearchInput
        className="col-span-2"
        value={filter.query}
        onChange={(e) => onChange({ ...filter, query: e.target.value })}
        onClear={() => onChange({ ...filter, query: '' })}
        placeholder="Search plate, company, reason, who…"
        aria-label="Search cancelled jobs"
      />
      <DateField id="cancelled-from" label="Cancelled from" value={filter.from} max={filter.to || undefined} onChange={(from) => onChange({ ...filter, from })} />
      <DateField id="cancelled-to" label="Cancelled to" value={filter.to} min={filter.from || undefined} onChange={(to) => onChange({ ...filter, to })} />
    </div>
  );
}

function emptyLine(total: number): string | null {
  return total === 0 ? 'No cancelled jobs in this window' : null;
}

/** Cancelled — an inert archive (starts collapsed); each row can be reopened to the Wait List. */
export default function CancelledSection({ jobs, onJobClick, onReopen, canReopen, reopeningId, openSignal = 0 }: {
  jobs: CancelledBacklogJob[];
  /** Row opened — the planner shows the job's history. */
  onJobClick?: (jobId: string) => void;
  onReopen?: (jobId: string) => void;
  canReopen: boolean;
  reopeningId: string | null;
  openSignal?: number;
}) {
  const { collapsed, toggle } = useCollapsible(true, openSignal);
  const people = usePeopleDirectory();
  const [page, setPage] = useState(0);
  const [filter, setFilterRaw] = useState<CancelledFilter>(NO_FILTER);
  // Any filter change restarts the pager — page 3 of the old list is meaningless.
  const setFilter = (f: CancelledFilter) => { setFilterRaw(f); setPage(0); };
  const shown = filterCancelled(jobs, filter);
  const { pageCount, current, start, visible } = pageWindow(shown, page);
  const filtered = shown.length !== jobs.length;
  return (
    <BacklogSectionShell
      id="backlog-cancelled"
      title="Cancelled"
      subtitle="Reopen sends the job back to the Wait List"
      count={<>{shown.length}{filtered && <span className="opacity-70">/{jobs.length}</span>}</>}
      collapsed={collapsed}
      onToggle={toggle}
      empty={emptyLine(jobs.length)}
    >
      <CancelledFilters filter={filter} onChange={setFilter} />
      {shown.length === 0 ? (
        <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-neutral-500">
          <span>No cancelled jobs match your filters</span>
          <button type="button" onClick={() => setFilter(NO_FILTER)} className="interactive touch-hit rounded-sm px-1 font-semibold text-ink underline">Clear filters</button>
        </div>
      ) : (
        <ul className="divide-y divide-neutral-100">
          {visible.map((j) => (
            <CancelledJobRow key={j.id} job={j} onOpen={onJobClick} onReopen={onReopen} canReopen={canReopen} reopening={reopeningId === j.id} personName={people.name} />
          ))}
        </ul>
      )}
      <ListPager page={current} pageCount={pageCount} rangeStart={start + 1} rangeEnd={start + visible.length} total={shown.length} onPage={setPage} label="cancelled jobs" />
    </BacklogSectionShell>
  );
}
