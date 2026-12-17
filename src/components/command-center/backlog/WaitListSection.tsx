'use client';

import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions, RowOpenButton, rowClickProps } from '@/components/ui/table';
import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import ListPager from '../ListPager';
import type { BacklogJob } from '../BacklogRow';
import BacklogSectionShell from './BacklogSectionShell';
import { useCollapsible } from './useCollapsible';
import { useWaitListTriage, type AgeFilter, type SortKey, type WaitJob } from './useWaitListTriage';
import { AGE_BUCKET_META } from './backlogAge';
import { useWaitListRunOrder, type RowOrder } from './useWaitListRunOrder';
import type { RailRunOrder } from '@/app/(dashboard)/command-center/_lib/useSectionRunOrder';
import RunOrderA11y from '@/app/(dashboard)/command-center/_components/run-order/RunOrderA11y';
import { reorderUnitProps } from '@/app/(dashboard)/command-center/_components/run-order/withGrip';

type Handler = ((id: string) => void) | undefined;

const AGE_FILTERS: AgeFilter[] = ['all', 'fresh', 'aging', 'stale', 'critical'];

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'run', label: 'Run order' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'newest', label: 'Newest first' },
  { value: 'company', label: 'Company A→Z' },
];

const isSortKey = (v: string): v is SortKey => SORT_OPTIONS.some((o) => o.value === v);

function rowLabel(job: WaitJob): string {
  const waiting = job.days != null ? `, waiting ${job.days} day${job.days === 1 ? '' : 's'}` : '';
  return `${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}${waiting}`;
}

interface RowHandlers { onJobClick: Handler; onPromote: Handler; onCancel: Handler; rowOrder: RowOrder }

function WaitBadges({ job }: { job: WaitJob }) {
  const { days, bucket } = job;
  return (
    <>
      {bucket && (
        <span title={`Waiting ${days} day${days === 1 ? '' : 's'}`}>
          <StatusBadge tone={bucket === 'critical' ? 'danger' : 'neutral'} size="sm">{days}d</StatusBadge>
        </span>
      )}
      {job.replRejected && (
        <span title="Customer rejected the replacement vehicle — re-plan this job">
          <StatusBadge tone="warning" size="sm">Repl. rejected</StatusBadge>
        </span>
      )}
    </>
  );
}

function WaitJobRow({ job, onJobClick, onPromote, onCancel, rowOrder }: RowHandlers & { job: WaitJob }) {
  const getFresh = useFreshRegistry();
  const plate = job.vehicleNumber || 'job';
  const open = () => onJobClick?.(job.id);
  const order = rowOrder(job);
  return (
    <li {...reorderUnitProps(order, job.id, glowClass(getFresh('detailing', job.id)))}>
      <div {...rowClickProps(open)} className={`flex cursor-pointer items-start gap-2 py-2 pr-4 hover:bg-neutral-50/70 ${order ? 'pl-1' : 'pl-4'}`}>
        {order && <div className="shrink-0">{order.grip}</div>}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <RowOpenButton onOpen={open} label={rowLabel(job)}>
              <span className="whitespace-nowrap text-sm font-medium tabular-nums text-ink">{job.vehicleNumber || '—'}</span>
            </RowOpenButton>
            <WaitBadges job={job} />
          </div>
          <p className="truncate text-xs text-neutral-500" title={job.company ?? undefined}>{job.company || '—'}</p>
          {job.jobScope && <p className="mt-0.5 truncate text-xs text-neutral-500" title={job.jobScope}>{job.jobScope}</p>}
        </div>
        <RowActions
          ariaLabel={`Actions for ${plate}`}
          primary={{ label: 'Promote', onClick: () => onPromote?.(job.id) }}
          items={onCancel ? [{ label: 'Cancel and remove', onClick: () => onCancel(job.id), danger: true }] : []}
        />
      </div>
    </li>
  );
}

function CriticalGroup({ jobs, ...handlers }: RowHandlers & { jobs: WaitJob[] }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border-b border-[var(--color-warm-border)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="interactive dashboard-touch flex w-full items-center justify-between gap-2 bg-[var(--color-muted-bg)] px-4 py-1.5 text-left"
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-danger-fg)]">
          <svg className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          Critical · 7 days or more
        </span>
        <span className="text-xs tabular-nums text-neutral-500">{jobs.length}</span>
      </button>
      {open && (
        <ul className="divide-y divide-neutral-100">
          {jobs.map((j) => <WaitJobRow key={j.id} job={j} {...handlers} />)}
        </ul>
      )}
    </div>
  );
}

function AgeChips({ counts, value, onChange }: { counts: Record<AgeFilter, number>; value: AgeFilter; onChange: (f: AgeFilter) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by age">
      {AGE_FILTERS.map((key) => {
        const active = value === key;
        const urgent = key === 'critical' && counts[key] > 0 && !active;
        const tone = active ? 'border-inverse bg-inverse text-on-inverse' : urgent ? 'border-[var(--status-danger-fg)]/30 text-[var(--status-danger-fg)] bg-surface-raised' : 'border-neutral-200 text-neutral-600 bg-surface-raised hover:border-neutral-300';
        return (
          // flat-allow: filter chip buttons
          <button key={key} type="button" onClick={() => onChange(key)} aria-pressed={active} className={`interactive touch-hit inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${tone}`}>
            {key === 'all' ? 'All' : AGE_BUCKET_META[key].label}
            <span className="tabular-nums opacity-70">{counts[key]}</span>
          </button>
        );
      })}
    </div>
  );
}

function TriageControls({ t }: { t: ReturnType<typeof useWaitListTriage> }) {
  return (
    <div className="space-y-2 border-b border-[var(--color-warm-border)] px-4 py-2">
      <SearchInput
        value={t.search}
        onChange={(e) => t.setSearch(e.target.value)}
        onClear={() => t.setSearch('')}
        placeholder="Search vehicle, company, scope…"
        aria-label="Search wait list"
      />
      <AgeChips counts={t.counts} value={t.ageFilter} onChange={t.setAgeFilter} />
      <div className="flex items-center gap-2 text-xs text-neutral-500">
        <span aria-hidden>Sort</span>
        <Select
          aria-label="Sort wait list"
          selectSize="compact"
          options={SORT_OPTIONS}
          value={t.sort}
          onChange={(e) => { if (isSortKey(e.target.value)) t.setSort(e.target.value); }}
        />
      </div>
    </div>
  );
}

function emptyMessage(total: number, shown: number): string | null {
  if (total === 0) return 'Wait list is clear';
  if (shown === 0) return 'No jobs match your filters';
  return null;
}

/** Wait List — the one lane big enough to need search, age filters, sort, a
 *  pinned Critical group and a CCE-set run order (the default sort). */
export default function WaitListSection({ jobs, onJobClick, onPromote, onCancel, openSignal = 0, runOrder: config }: {
  jobs: BacklogJob[];
  onJobClick?: (jobId: string) => void;
  onPromote?: (jobId: string) => void;
  onCancel?: (jobId: string) => void;
  openSignal?: number;
  /** Planner context for the run order; absent = no run order. */
  runOrder?: RailRunOrder;
}) {
  const { collapsed, toggle } = useCollapsible(false, openSignal);
  const t = useWaitListTriage(jobs);
  const w = useWaitListRunOrder(t, config);
  const handlers = { onJobClick, onPromote, onCancel, rowOrder: w.rowOrder };
  const empty = emptyMessage(jobs.length, t.sorted.length);
  const badges = t.counts.critical > 0 ? (
    <span title="Jobs waiting 7 days or more"><StatusBadge tone="danger" size="sm">{t.counts.critical} critical</StatusBadge></span>
  ) : null;
  return (
    <BacklogSectionShell
      id="backlog-wait-list"
      title="Wait list"
      count={<>{t.sorted.length}{t.sorted.length !== jobs.length && <span className="opacity-70">/{jobs.length}</span>}</>}
      badges={badges}
      collapsed={collapsed}
      onToggle={toggle}
    >
      {jobs.length > 0 && <TriageControls t={t} />}
      <RunOrderA11y api={w.api} />
      {empty ? (
        <EmptyState compact bare title={empty} />
      ) : (
        <>
          {w.page.critical.length > 0 && <CriticalGroup jobs={w.page.critical} {...handlers} />}
          {w.page.rest.length > 0 && (
            <ul data-reorder-list className="divide-y divide-neutral-100">
              {w.page.rest.map((j) => <WaitJobRow key={j.id} job={j} {...handlers} />)}
            </ul>
          )}
          <ListPager page={w.page.current} pageCount={w.page.pageCount} rangeStart={w.page.start + 1} rangeEnd={w.page.start + w.page.visible.length} total={t.sorted.length} onPage={t.setPage} label="wait list" />
        </>
      )}
    </BacklogSectionShell>
  );
}
