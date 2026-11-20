'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { queueSummary, type StatusTone } from '@/lib/mobile/statusLanguage';
import { completedRoute } from '@/lib/mobile/routes';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { AssignmentCard } from '@/lib/mobile/types';
import { countActive, countDoneToday, summaryItems, type SummaryItem } from '../_lib/jobsSummary';

/** Same cache keys as the list — the active count is free; history is read
 *  from cache only (filled when Completed jobs opens), never fetched here. */
function useCards(queryKey: readonly unknown[], path: string, enabled: boolean): AssignmentCard[] | undefined {
  const { data } = useQuery<AssignmentCard[], Error>({
    queryKey,
    queryFn: ({ signal }) => mobileApi.get<AssignmentCard[]>(path, signal),
    staleTime: 30_000,
    enabled,
    retry: (count, err) => !(err instanceof MobileApiError && err.status === 401) && count < 2,
  });
  return data;
}

const VALUE_TONE: Record<StatusTone, string> = {
  neutral: 'text-charcoal',
  info: 'text-[var(--status-info-fg)]',
  success: 'text-[var(--color-success)]',
  warning: 'text-[var(--color-warning)]',
  danger: 'text-[var(--color-danger)]',
};

const ITEM_LAYOUT = 'flex min-h-12 w-full flex-col items-start justify-center px-3 py-2 text-left';

const ITEM_LINK_CLASS = cn('interactive hover:bg-[var(--color-muted-bg)]', ITEM_LAYOUT);

/** Full-width queue row under the two count cells (only shown when work waits). */
const SYNC_ITEM_CLASS =
  'interactive flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--color-muted-bg)]';

function ItemBody({ item }: { item: SummaryItem }) {
  return (
    <>
      {item.value && (
        <span className={cn('text-lg leading-6 font-bold tabular-nums', VALUE_TONE[item.tone])}>{item.value}</span>
      )}
      <span className={cn('text-mobile-label', item.value ? 'text-neutral-600' : cn('font-semibold', VALUE_TONE[item.tone]))}>
        {item.label}
      </span>
    </>
  );
}

function SyncRow({ item }: { item: SummaryItem }) {
  return (
    <Link href="/m/sync" className={SYNC_ITEM_CLASS}>
      <span className={cn('text-mobile-support font-semibold', VALUE_TONE[item.tone])}>{item.label}</span>
      <span className="text-mobile-label font-semibold text-neutral-600">Open Sync ›</span>
    </Link>
  );
}

function SummaryCell({ item }: { item: SummaryItem }) {
  if (item.target === 'sync') return <SyncRow item={item} />;
  if (item.target === 'completed') {
    return (
      <Link href={completedRoute('jobs')} className={ITEM_LINK_CLASS}>
        <ItemBody item={item} />
      </Link>
    );
  }
  // The active count describes the list right below — nothing to open.
  return (
    <p className={cn('m-0', ITEM_LAYOUT)}>
      <ItemBody item={item} />
    </p>
  );
}

/**
 * Compact summary under the Jobs header: active jobs (the list below) and
 * visits done TODAY (never all-time, never a placeholder number) side by
 * side — the latter opens Completed jobs; the send queue joins as a
 * full-width row only when something waits or failed ("All sent" lives in
 * the header pill).
 */
export default function JobsSummary() {
  const active = useCards(['mobile-assignments'], '/api/mobile/assignments', true);
  const completed = useCards(['mobile-assignments', 'completed'], '/api/mobile/assignments?completed=1', false);
  const { online, pending, failed, storageError } = useOfflineQueue();
  const items = summaryItems({
    active: countActive(active),
    doneToday: countDoneToday(completed),
    queue: queueSummary({ online, pending, failed, storageError }),
  });

  return (
    <nav aria-label="Your work summary" className="px-4 pt-3">
      <ul className="card m-0 grid list-none grid-cols-2 overflow-hidden p-0">
        {items.map((item) => (
          <li
            key={item.target}
            className={cn(
              'min-w-0',
              item.target === 'completed' && 'border-l border-[var(--color-warm-border)]',
              item.target === 'sync' && 'col-span-2 border-t border-[var(--color-warm-border)]',
            )}
          >
            <SummaryCell item={item} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
