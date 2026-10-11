'use client';

import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions } from '@/components/ui/table';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';
import ListPager from '../ListPager';
import type { BacklogJob } from '../BacklogRow';
import BacklogSectionShell from './BacklogSectionShell';
import { useCollapsible } from './useCollapsible';
import { useWaitListTriage, type AgeFilter, type SortKey, type WaitJob } from './useWaitListTriage';
import { AGE_BUCKET_META } from './backlogAge';

type Handler = ((id: string) => void) | undefined;

const AGE_FILTERS: AgeFilter[] = ['all', 'fresh', 'aging', 'stale', 'critical'];

function WaitJobRow({ job, onJobClick, onPromote, onCancel }: { job: WaitJob; onJobClick: Handler; onPromote: Handler; onCancel: Handler }) {
  const getFresh = useFreshRegistry();
  const { days, bucket } = job;
  const plate = job.vehicleNumber || 'job';
  const open = () => onJobClick?.(job.id);
  return (
    <li className={glowClass(getFresh('detailing', job.id))}>
      <div className="flex items-start gap-2 px-4 py-2">
        <div
          role="button"
          tabIndex={0}
          onClick={open}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
          aria-label={`${job.vehicleNumber || 'Unknown vehicle'}${job.company ? ` — ${job.company}` : ''}${days != null ? `, waiting ${days} days` : ''}`}
          className="interactive min-w-0 flex-1 cursor-pointer rounded-md text-left hover:bg-neutral-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <p className="whitespace-nowrap text-sm font-medium tabular-nums text-charcoal">{job.vehicleNumber || '—'}</p>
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

function CriticalGroup({ jobs, onJobClick, onPromote, onCancel }: { jobs: WaitJob[]; onJobClick: Handler; onPromote: Handler; onCancel: Handler }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border-b border-[var(--color-warm-border)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="interactive flex w-full items-center justify-between gap-2 bg-[var(--color-muted-bg)] px-4 py-1.5 text-left"
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-danger-fg)]">
          <svg className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          Critical · 7+ days
        </span>
        <span className="text-xs tabular-nums text-neutral-500">{jobs.length}</span>
      </button>
      {open && (
        <ul className="divide-y divide-neutral-100">
          {jobs.map((j) => <WaitJobRow key={j.id} job={j} onJobClick={onJobClick} onPromote={onPromote} onCancel={onCancel} />)}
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
        const tone = active ? 'border-charcoal bg-charcoal text-white' : urgent ? 'border-[var(--status-danger-fg)]/30 text-[var(--status-danger-fg)] bg-white' : 'border-neutral-200 text-neutral-600 bg-white hover:border-neutral-300';
        return (
          <button key={key} type="button" onClick={() => onChange(key)} aria-pressed={active} className={`interactive inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}>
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
      <input
        type="text"
        value={t.search}
        onChange={(e) => t.setSearch(e.target.value)}
        placeholder="Search vehicle, company, scope…"
        aria-label="Search wait list"
        className="h-8 w-full rounded-md border border-neutral-200 bg-white px-2 text-sm placeholder:text-neutral-400 focus:border-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
      />
      <AgeChips counts={t.counts} value={t.ageFilter} onChange={t.setAgeFilter} />
      <label className="flex items-center gap-2 text-xs text-neutral-500">
        Sort
        <select
          value={t.sort}
          onChange={(e) => t.setSort(e.target.value as SortKey)}
          className="h-7 rounded-md border border-neutral-200 bg-white px-1.5 text-xs focus:border-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
        >
          <option value="oldest">Oldest first</option>
          <option value="newest">Newest first</option>
          <option value="company">Company A→Z</option>
        </select>
      </label>
    </div>
  );
}

function emptyMessage(total: number, shown: number): string | null {
  if (total === 0) return 'Wait list is clear';
  if (shown === 0) return 'No jobs match your filters';
  return null;
}

/** Wait List — the one lane big enough to need search, age filters, sort and a pinned Critical group. */
export default function WaitListSection({ jobs, onJobClick, onPromote, onCancel, openSignal = 0 }: {
  jobs: BacklogJob[];
  onJobClick?: (jobId: string) => void;
  onPromote?: (jobId: string) => void;
  onCancel?: (jobId: string) => void;
  openSignal?: number;
}) {
  const { collapsed, toggle } = useCollapsible(false, openSignal);
  const t = useWaitListTriage(jobs);
  const empty = emptyMessage(jobs.length, t.sorted.length);
  const badges = t.counts.critical > 0 ? (
    <span title="Jobs waiting more than 7 days"><StatusBadge tone="danger" size="sm">{t.counts.critical} critical</StatusBadge></span>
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
      {empty ? (
        <EmptyState compact bare title={empty} />
      ) : (
        <>
          {t.critical.length > 0 && <CriticalGroup jobs={t.critical} onJobClick={onJobClick} onPromote={onPromote} onCancel={onCancel} />}
          {t.rest.length > 0 && (
            <ul className="divide-y divide-neutral-100">
              {t.rest.map((j) => <WaitJobRow key={j.id} job={j} onJobClick={onJobClick} onPromote={onPromote} onCancel={onCancel} />)}
            </ul>
          )}
          <ListPager page={t.current} pageCount={t.pageCount} rangeStart={t.start + 1} rangeEnd={t.start + t.visibleCount} total={t.sorted.length} onPage={t.setPage} label="wait list" />
        </>
      )}
    </BacklogSectionShell>
  );
}
