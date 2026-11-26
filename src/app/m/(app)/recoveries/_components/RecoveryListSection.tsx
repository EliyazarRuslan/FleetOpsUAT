'use client';

import { useMemo } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import RecoveryRow, { type RecoveryListItem } from '@/components/mobile/RecoveryRow';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import { isUnclaimed } from '@/components/mobile/recovery-row/recoveryRow.helpers';
import Spinner from '@/components/ui/spinner';
import Button from '@/components/ui/Button';
import { formatCheckedAt } from '@/lib/mobile/format';
import { listState, staleNotice, type ListFacts } from '@/lib/mobile/listState';
import { RECOVERY_COPY, groupPool, type RecoveryTab } from '../_lib/recoveryList';

interface RecoveryListSectionProps {
  current: UseQueryResult<RecoveryListItem[], Error>;
  displayed: RecoveryListItem[];
  /** Which list this is: Recovery shows 'active', Completed jobs shows 'completed'. */
  tab: RecoveryTab;
  online: boolean;
  onOpen: (r: RecoveryListItem) => void;
  /** Active pool only — completed recoveries cannot be claimed. */
  acceptingId?: string | null;
  onAccept?: (id: string) => void;
}

type RowHandlers = Pick<RecoveryListSectionProps, 'tab' | 'acceptingId' | 'onOpen' | 'onAccept'>;

function Rows({ items, tab, acceptingId, onOpen, onAccept }: RowHandlers & { items: RecoveryListItem[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 md:grid md:grid-cols-2 md:items-start p-0">
      {items.map((r) => (
        <li key={r.id}>
          <RecoveryRow
            recovery={r}
            onClick={() => onOpen(r)}
            onAccept={
              // Any SRT (1/2/3) may claim an unclaimed pool job — first Accept wins.
              tab === 'active' && onAccept && isUnclaimed(r) && !r.mine ? () => onAccept(r.id) : undefined
            }
            accepting={acceptingId === r.id}
          />
        </li>
      ))}
    </ul>
  );
}

/** Active pool: Yours / Open pool / Taken by others, each with a count and a one-line hint. */
function GroupedPool({ items, ...handlers }: RowHandlers & { items: RecoveryListItem[] }) {
  const groups = useMemo(() => groupPool(items), [items]);
  return (
    <div className="flex flex-col gap-5 px-4 py-3">
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`recovery-group-${g.key}`} className="flex flex-col gap-2">
          <div>
            <h2
              id={`recovery-group-${g.key}`}
              className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-600"
            >
              {g.title} · {g.items.length}
            </h2>
            <p className="m-0 text-mobile-support text-neutral-600">{g.hint}</p>
          </div>
          <Rows items={g.items} {...handlers} />
        </section>
      ))}
    </div>
  );
}

function emptyCopy(state: 'error' | 'offline-empty' | 'empty', tab: RecoveryTab) {
  if (state === 'error') return RECOVERY_COPY.error;
  if (state === 'offline-empty') return RECOVERY_COPY.offlineEmpty;
  return tab === 'completed' ? RECOVERY_COPY.completedEmpty : RECOVERY_COPY.activeEmpty;
}

/** Recovery list body: loading / honest empty-error-offline states / grouped list. */
export default function RecoveryListSection({ current, displayed, online, ...handlers }: RecoveryListSectionProps) {
  const facts: ListFacts = { isLoading: current.isLoading, isError: current.isError, online, count: displayed.length };
  const state = listState(facts);
  const refetch = () => void current.refetch();

  if (state === 'loading') {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state !== 'list') {
    const copy = emptyCopy(state, handlers.tab);
    const message = state === 'error' ? current.error?.message : '';
    return (
      <MobileEmptyState
        tone={state === 'error' ? 'error' : 'neutral'}
        title={copy.title}
        description={message ? `${message}. ${copy.description}` : copy.description}
        checkedAt={current.dataUpdatedAt || null}
        secondary={state === 'empty' ? null : { label: 'Open Sync', href: '/m/sync' }}
        action={
          <Button variant="command" size="lg" className="text-mobile-body" onClick={refetch}>
            {state === 'error' ? 'Try again' : 'Refresh'}
          </Button>
        }
      />
    );
  }
  const stale = staleNotice(facts, 'recoveries');
  return (
    <div className="flex flex-1 flex-col">
      {stale && (
        <p role="status" className="chip-warning mx-4 mt-3 rounded-md px-3 py-2 text-mobile-support">
          {stale} {formatCheckedAt(current.dataUpdatedAt)}
        </p>
      )}
      {handlers.tab === 'active' ? (
        <GroupedPool items={displayed} {...handlers} />
      ) : (
        <div className="px-4 py-3">
          <Rows items={displayed} {...handlers} />
        </div>
      )}
    </div>
  );
}
