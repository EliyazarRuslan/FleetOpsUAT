'use client';

import { useState, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { fmtDateTime } from '@/lib/format/date';
import { pageHistory, type CaseHistoryEvent } from './historyEvents';
import type { SemanticTone } from '@/components/ui/statusTones';

interface CaseHistoryProps {
  /** Newest first — build with mergeHistory / fromJourney / fromRunnerEvents. */
  events: readonly CaseHistoryEvent[];
  title?: string;
  loading?: boolean;
  /** Load failure message; the timeline still shows whatever events arrived. */
  error?: string | null;
  onRetry?: () => void;
  emptyText?: string;
  pageSize?: number;
  /** Extra content under the timeline, e.g. the runner-link feed. */
  children?: ReactNode;
  /** Hide the heading when the surrounding panel already titles the timeline. */
  showTitle?: boolean;
}

const DOT: Record<SemanticTone, string> = {
  neutral: 'bg-[var(--status-neutral-fg)]',
  info: 'bg-[var(--status-info-fg)]',
  success: 'bg-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-fg)]',
};

function LoadingRows() {
  return (
    <div aria-busy="true" aria-label="Loading history" role="status" className="space-y-3">
      {['a', 'b', 'c'].map((k) => (
        <div key={k} className="space-y-1.5">
          <Skeleton className="h-3 w-48 rounded" />
          <Skeleton className="h-2.5 w-28 rounded" />
        </div>
      ))}
    </div>
  );
}

function EventRow({ event }: { event: CaseHistoryEvent }) {
  const meta = [fmtDateTime(event.at, 'Time not recorded'), event.actor ? `by ${event.actor}` : null].filter(Boolean).join(' · ');
  return (
    <li className="relative">
      <span aria-hidden className={`absolute -left-[21px] top-1 size-2.5 rounded-full ring-2 ring-surface-raised ${DOT[event.tone]}`} />
      <p className="text-sm font-semibold leading-snug text-ink">{event.title}</p>
      {event.detail && <p className="break-words text-xs text-neutral-600">{event.detail}</p>}
      <p className="text-xs tabular-nums text-neutral-500">{meta}</p>
    </li>
  );
}

function Pager({ start, shown, total, page, pageCount, onPage }: { start: number; shown: number; total: number; page: number; pageCount: number; onPage: (p: number) => void }) {
  const btn = 'interactive rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="mt-3 flex items-center justify-between gap-3 border-t border-neutral-100 pt-2">
      <p className="text-xs text-neutral-500">{start + 1}–{start + shown} of {total} · newest first</p>
      <div className="flex items-center gap-1">
        <button type="button" className={btn} disabled={page === 0} onClick={() => onPage(page - 1)}>Newer</button>
        <button type="button" className={btn} disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)}>Older</button>
      </div>
    </div>
  );
}

function Timeline({ events, pageSize }: { events: readonly CaseHistoryEvent[]; pageSize: number }) {
  const [page, setPage] = useState(0);
  const view = pageHistory(events, page, pageSize);
  return (
    <>
      <ol className="relative ml-1.5 space-y-3 border-l border-neutral-200 pl-4">
        {view.visible.map((e) => <EventRow key={e.id} event={e} />)}
      </ol>
      {view.pageCount > 1 && (
        <Pager start={view.start} shown={view.visible.length} total={events.length} page={view.page} pageCount={view.pageCount} onPage={setPage} />
      )}
    </>
  );
}

/**
 * History / Journey panel for any case type: a paged, newest-first timeline
 * with tone dots, a skeleton while loading, an inline error with Retry and a
 * plain empty line. Feed it events mapped through the historyEvents adapters.
 */
export default function CaseHistory({ events, title = 'History', loading = false, error, onRetry, emptyText = 'No history recorded yet.', pageSize = 6, children, showTitle = true }: CaseHistoryProps) {
  const retry = onRetry ? <button type="button" onClick={onRetry} className="interactive rounded-sm px-1 text-xs font-semibold underline">Retry</button> : undefined;
  return (
    <section aria-label={title}>
      {showTitle && <h3 className="section-title mb-2">{title}</h3>}
      {error && <ErrorInlineAlert message={error} action={retry} className="mb-3" />}
      {loading && events.length === 0 && <LoadingRows />}
      {!loading && events.length === 0 && !error && <p className="text-xs text-neutral-500">{emptyText}</p>}
      {events.length > 0 && <Timeline events={events} pageSize={pageSize} />}
      {children && <div className="mt-3">{children}</div>}
    </section>
  );
}
