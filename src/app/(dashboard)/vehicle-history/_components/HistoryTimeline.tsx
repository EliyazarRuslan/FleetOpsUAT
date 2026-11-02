'use client';

import { useMemo, useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import Spinner from '@/components/ui/spinner';
import { groupEventsByMonth } from '../_lib/grouping';
import type { VehicleTimelineEvent } from '../_lib/types';
import TimelineRow from './TimelineRow';

/** Events per page — the card stays a readable height instead of a scroll well. */
const PAGE_SIZE = 10;

interface HistoryTimelineProps {
  events: readonly VehicleTimelineEvent[];
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  /** More history exists on the server beyond what `events` currently holds. */
  hasMore: boolean;
  loadingMore: boolean;
  /** Fetches the next server chunk — called when paging past what's loaded. */
  onLoadMore: () => void;
  /** Export control — lives in the card header, beside the title. */
  actions?: React.ReactNode;
  /** Shown when the filters, rather than the vehicle, produced nothing. */
  filtered: boolean;
  incomplete?: boolean;
}

export default function HistoryTimeline({
  events,
  loading,
  error,
  onRetry,
  hasMore,
  loadingMore,
  onLoadMore,
  actions,
  filtered,
  incomplete = false,
}: HistoryTimelineProps) {
  const [page, setPage] = useState(0);

  // Loaded events cover pages [0, loadedPages); the server may hold more.
  const loadedPages = Math.max(1, Math.ceil(events.length / PAGE_SIZE));
  const current = Math.min(page, loadedPages - 1);
  const start = current * PAGE_SIZE;
  const visible = useMemo(
    () => events.slice(start, start + PAGE_SIZE),
    [events, start],
  );
  const groups = useMemo(() => groupEventsByMonth(visible), [visible]);

  const canGoOlder = current < loadedPages - 1 || hasMore;

  /**
   * Paging past the loaded events pulls the next server chunk first — the page
   * index only advances once there is something to show, so "Older" never
   * lands on a blank page while a fetch is in flight.
   */
  function goOlder(): void {
    if (loadingMore) return;
    if (current < loadedPages - 1) {
      setPage(current + 1);
      // Warm the next chunk so the following click is instant.
      if (current + 1 >= loadedPages - 1 && hasMore) onLoadMore();
      return;
    }
    if (hasMore) {
      setPage(current + 1);
      onLoadMore();
    }
  }

  return (
    <section className="card overflow-hidden p-5">
      <div className="control-room-band -mx-5 -mt-5 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">
            Timeline
          </p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-ink">Activity history</h2>
          <p className="band-caption mt-1 text-xs text-neutral-500">Newest first · All times SGT (UTC+8)</p>
        </div>
        {actions}
      </div>

      {loading && <TimelineSkeleton />}

      {!loading && error && <TimelineError error={error} onRetry={onRetry} />}

      {!loading && !error && events.length === 0 && (incomplete ? <EmptyState bare className="py-6" title="History is incomplete" description="Some sources could not be loaded. Retry before concluding that no records exist." /> : <TimelineEmpty filtered={filtered} />)}

      {!loading && events.length > 0 && (
        <div className="mt-5 space-y-6">
          {groups.map((group) => (
            <div key={group.key}>
              <h3 className="label-section sticky top-0 z-10 bg-surface-raised/95 py-1 backdrop-blur-sm">{group.label}</h3>
              <ol className="relative ml-1.5 mt-1 border-l border-[var(--color-warm-border)] pl-6">
                {group.events.map((event) => (
                  <TimelineRow key={event.id} event={event} />
                ))}
              </ol>
            </div>
          ))}

          {(loadedPages > 1 || hasMore) ? <TimelinePager
            start={start}
            visibleCount={visible.length}
            total={events.length}
            hasMore={hasMore}
            current={current}
            loadedPages={loadedPages}
            loadingMore={loadingMore}
            canGoOlder={canGoOlder}
            onNewer={() => setPage(current - 1)}
            onOlder={goOlder}
          /> : <p className="border-t border-[var(--color-warm-border)] pt-3 text-xs text-neutral-500">{events.length} event{events.length === 1 ? '' : 's'} · Newest first</p>}
        </div>
      )}
    </section>
  );
}

function TimelineError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <EmptyState
      bare
      tone="error"
      title="Couldn't load this history"
      description={error.message}
      action={
        <button
          type="button"
          onClick={onRetry}
          className="interactive h-9 rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)]"
        >
          Try again
        </button>
      }
    />
  );
}

function TimelineEmpty({ filtered }: { filtered: boolean }) {
  return (
    <EmptyState
      bare
      className="py-6"
      title={filtered ? 'Nothing matches these filters' : 'Nothing recorded yet'}
      description={
        filtered
          ? 'Widen the date range or select All activity.'
          : 'No history was returned by the connected sources for this vehicle.'
      }
    />
  );
}

interface TimelinePagerProps {
  start: number;
  visibleCount: number;
  total: number;
  hasMore: boolean;
  current: number;
  loadedPages: number;
  loadingMore: boolean;
  canGoOlder: boolean;
  onNewer: () => void;
  onOlder: () => void;
}

function TimelinePager({
  start,
  visibleCount,
  total,
  hasMore,
  current,
  loadedPages,
  loadingMore,
  canGoOlder,
  onNewer,
  onOlder,
}: TimelinePagerProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-warm-border)] pt-3">
      <p className="text-xs text-neutral-500">
        {start + 1}–{start + visibleCount} of {total}
        {hasMore ? '+' : ''} · newest first
      </p>
      <div className="flex items-center gap-1.5">
        <PagerButton label="Newer" disabled={current === 0} onClick={onNewer} />
        <span className="px-1 text-xs font-semibold tabular-nums text-neutral-500">
          Page {current + 1}
          {hasMore ? '' : ` / ${loadedPages}`}
        </span>
        <PagerButton
          label={loadingMore ? 'Loading' : 'Older'}
          disabled={!canGoOlder || loadingMore}
          loading={loadingMore}
          onClick={onOlder}
        />
      </div>
    </div>
  );
}

function PagerButton({
  label,
  disabled,
  loading,
  onClick,
}: {
  label: string;
  disabled: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="interactive inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-3 text-xs font-semibold text-ink hover:bg-[var(--color-muted-bg)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-surface-raised"
    >
      {loading && <Spinner size="sm" />}
      {label}
    </button>
  );
}

const SKELETON_ROWS = ['a', 'b', 'c', 'd', 'e'];

function TimelineSkeleton() {
  return (
    <output className="mt-5 block space-y-4" aria-busy="true" aria-label="Loading vehicle history">
      <Skeleton className="h-3 w-28" />
      {SKELETON_ROWS.map((row) => (
        <div key={row} className="flex gap-4">
          <Skeleton className="mt-1 size-2.5 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </output>
  );
}
