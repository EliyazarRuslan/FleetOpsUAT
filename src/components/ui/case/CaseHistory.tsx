'use client';

import { DISABLED_CONTROL, FOCUS_RING } from '../controlStates';
import { useState, type ReactNode } from 'react';
import Button from '@/components/ui/Button';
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

/** v2 tone dot: solid tone with a 3px ring in the tone's tint. */
const DOT: Record<SemanticTone, string> = {
  neutral: 'bg-[var(--status-neutral-fg)] ring-[var(--status-neutral-bg)]',
  info: 'bg-[var(--status-info-fg)] ring-[var(--status-info-bg)]',
  success: 'bg-[var(--status-success-fg)] ring-[var(--status-success-bg)]',
  warning: 'bg-[var(--status-warning-fg)] ring-[var(--status-warning-bg)]',
  danger: 'bg-[var(--status-danger-fg)] ring-[var(--status-danger-bg)]',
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

/** One entry: tone dot, what happened with who / detail under it, time on the right. */
function EventRow({ event }: { event: CaseHistoryEvent }) {
  const when = fmtDateTime(event.at, 'Time not recorded');
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[1.25rem_minmax(0,1fr)_auto]">
      <span aria-hidden className={`mt-1 size-3 rounded-full ring-[3px] ${DOT[event.tone]}`} />
      <div className="min-w-0">
        <p className="text-sm font-medium leading-5 text-ink">{event.title}</p>
        {event.detail && <p className="break-words text-sm text-neutral-500">{event.detail}</p>}
        {event.actor && <p className="text-sm text-neutral-500">by {event.actor}</p>}
      </div>
      <p className="col-start-2 whitespace-nowrap text-sm tabular-nums text-neutral-600 sm:col-start-3">{when}</p>
    </li>
  );
}

function Pager({ start, shown, total, page, pageCount, onPage }: { start: number; shown: number; total: number; page: number; pageCount: number; onPage: (p: number) => void }) {
  const btn = `interactive touch-hit rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] ${DISABLED_CONTROL} ${FOCUS_RING}`;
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
      <ol className="space-y-3.5">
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
  const retry = onRetry ? <Button variant="ghost" size="md" onClick={onRetry} className="underline">Retry</Button> : undefined;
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
