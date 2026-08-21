'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

interface JourneyEvent {
  at: string | null;
  kind: string;
  label: string;
  detail?: string;
}

const KIND_DOT: Record<string, string> = {
  CREATED: 'bg-neutral-400',
  CARRY_FORWARD: 'bg-amber-500',
  REPL_REJECTED: 'bg-amber-600',
  MANUAL: 'bg-sky-500',
  PROMOTE: 'bg-sky-500',
  REOPENED: 'bg-sky-600',
  ATTENDED: 'bg-emerald-500',
  READY_RETURN: 'bg-[var(--color-primary)]',
  COMPLETED: 'bg-emerald-600',
  EDITED: 'bg-violet-500',
  RENTAL_STATE_CHANGED: 'bg-sky-400',
  RECOVERY_ACCEPTED: 'bg-emerald-500',
  RECOVERY_ASSIGNED: 'bg-sky-500',
  RECOVERY_RETURNED: 'bg-amber-600',
  RECOVERY_PENDED: 'bg-amber-500',
  RECOVERY_PEND_REPLACEMENT: 'bg-amber-600',
  RECOVERY_CANCELLED: 'bg-red-500',
  RECOVERY_STATUS: 'bg-emerald-600',
};

function fmtAt(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' });
  } catch {
    return '';
  }
}

/** Entries per page — the panel stays a fixed height instead of scrolling. */
const PAGE_SIZE = 5;

/**
 * Job Journey — vertical timeline of everything that happened to a job:
 * returned ← attended ← edits ← carried forward ← created, newest first,
 * paged so a long-running job doesn't turn the card into a scroll well.
 * Fetched lazily when the expanded card renders it.
 */
export default function JobJourneyTimeline({ jobId }: { jobId: string }) {
  const [page, setPage] = useState(0);
  const { data, isLoading } = useQuery<{ success: boolean; data?: { events: JourneyEvent[] } }>({
    queryKey: ['job-journey', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/journey?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error('Failed to load job journey');
      return res.json();
    },
    staleTime: 30_000,
  });

  const events = data?.data?.events ?? [];

  if (isLoading) return <p className="text-xs text-neutral-400">Loading journey…</p>;
  if (events.length === 0) return <p className="text-xs text-neutral-400">No history yet.</p>;

  const pageCount = Math.ceil(events.length / PAGE_SIZE);
  // A refetch can shrink the list under the current page — clamp rather than
  // render an empty page.
  const current = Math.min(page, pageCount - 1);
  const start = current * PAGE_SIZE;
  const visible = events.slice(start, start + PAGE_SIZE);

  return (
    <div>
      <ol className="relative ml-1.5 space-y-3 border-l border-neutral-200 pl-4">
        {visible.map((e) => (
          <li key={`${e.kind}-${e.at ?? 'na'}-${e.label}`} className="relative">
            <span
              className={`absolute -left-[21px] top-1 size-2.5 rounded-full ring-2 ring-white ${KIND_DOT[e.kind] ?? 'bg-neutral-300'}`}
              aria-hidden
            />
            <p className="text-xs font-semibold leading-snug text-charcoal">{e.label}</p>
            <p className="text-[11px] text-neutral-400">
              {fmtAt(e.at)}
              {e.detail ? ` · ${e.detail}` : ''}
            </p>
          </li>
        ))}
      </ol>

      {pageCount > 1 && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-neutral-100 pt-2">
          <p className="text-[11px] text-neutral-400">
            {start + 1}–{start + visible.length} of {events.length} · newest first
          </p>
          <div className="flex items-center gap-1">
            <PagerButton
              label="Newer"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            />
            <span className="px-1 text-[11px] font-semibold tabular-nums text-neutral-500">
              {current + 1}/{pageCount}
            </span>
            <PagerButton
              label="Older"
              disabled={current >= pageCount - 1}
              onClick={() => setPage(current + 1)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function PagerButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="interactive rounded-md border border-neutral-200 px-2 py-1 text-[11px] font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-neutral-200 disabled:hover:text-neutral-600"
    >
      {label}
    </button>
  );
}
