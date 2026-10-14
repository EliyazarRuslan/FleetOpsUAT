'use client';

import { useMemo } from 'react';
import AssignmentCard from '@/components/mobile/AssignmentCard';
import MobileEmptyState, { type EmptySecondary } from '@/components/mobile/kit/MobileEmptyState';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { dayLabel, type CompletedDayGroup } from '@/lib/mobile/completedFilter';
import { showsOnAssignmentsTab } from '@/lib/mobile/assignmentVisibility';
import { formatCheckedAt } from '@/lib/mobile/format';
import { groupQueueByJob, type QueueByJob } from '@/lib/mobile/jobQueueState';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';
import type { AssignmentTab } from '../useAssignmentsList';
import { cardQueueState } from '../_lib/cardQueue';
import { listState, staleNotice, type ListFacts } from '@/lib/mobile/listState';
import { JOBS_COPY } from '../_lib/jobsView';
import ActiveJobs from './ActiveJobs';

interface AssignmentsBodyProps {
  tab: AssignmentTab;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string;
  assignments: AssignmentCardType[] | undefined;
  completedGroups: CompletedDayGroup[];
  shownCount: number;
  filtersActive: boolean;
  /** When the server last answered for this tab (ms; 0 = never). */
  checkedAt: number;
  online: boolean;
  onRefresh: () => void;
  onClearFilters: () => void;
  onShowTab: (tab: AssignmentTab) => void;
}

function visibleCount(tab: AssignmentTab, cards: AssignmentCardType[] | undefined): number {
  if (!cards) return 0;
  return tab === 'active' ? cards.filter(showsOnAssignmentsTab).length : cards.length;
}

/** Scrollable body of the Jobs screen: loading / error / offline / empty / list. */
export default function AssignmentsBody(props: AssignmentsBodyProps) {
  const { tab, isLoading, isError, online, assignments } = props;
  const { items } = useOfflineQueue();
  const byJob = useMemo(() => groupQueueByJob(items), [items]);
  const facts: ListFacts = { isLoading, isError, online, count: visibleCount(tab, assignments) };
  const state = listState(facts);

  if (state === 'loading') {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state !== 'list') return <NoListState {...props} state={state} />;

  const stale = staleNotice(facts, 'jobs');
  return (
    <>
      {stale && (
        <p role="status" className="chip-warning mx-4 mt-3 rounded-md px-3 py-2 text-mobile-support">
          {stale} {formatCheckedAt(props.checkedAt)}
        </p>
      )}
      {tab === 'completed' ? (
        <CompletedList {...props} byJob={byJob} />
      ) : (
        <ActiveJobs assignments={assignments ?? []} byJob={byJob} />
      )}
    </>
  );
}

type NoListKind = 'error' | 'offline-empty' | 'empty';

function noListCopy(state: NoListKind, tab: AssignmentTab) {
  if (state === 'error') return JOBS_COPY.error;
  if (state === 'offline-empty') return JOBS_COPY.offlineEmpty;
  return tab === 'completed' ? JOBS_COPY.completedEmpty : JOBS_COPY.activeEmpty;
}

function noListSecondary(state: NoListKind, tab: AssignmentTab, onShowTab: (t: AssignmentTab) => void): EmptySecondary {
  if (state !== 'empty') return { label: 'Open Sync', href: '/m/sync' };
  return tab === 'completed'
    ? { label: 'Back to active jobs', onClick: () => onShowTab('active') }
    : { label: 'See finished visits', onClick: () => onShowTab('completed') };
}

function NoListState({
  state,
  tab,
  errorMessage,
  checkedAt,
  onRefresh,
  onShowTab,
}: AssignmentsBodyProps & { state: NoListKind }) {
  const copy = noListCopy(state, tab);
  return (
    <MobileEmptyState
      tone={state === 'error' ? 'error' : 'neutral'}
      title={copy.title}
      description={state === 'error' && errorMessage ? `${errorMessage}. ${copy.description}` : copy.description}
      checkedAt={checkedAt || null}
      secondary={noListSecondary(state, tab, onShowTab)}
      action={
        <Button variant="command" size="lg" className="text-mobile-body" onClick={onRefresh}>
          {state === 'error' ? 'Try again' : 'Refresh'}
        </Button>
      }
    />
  );
}

function CompletedList({
  completedGroups,
  shownCount,
  filtersActive,
  onClearFilters,
  byJob,
}: AssignmentsBodyProps & { byJob: QueueByJob }) {
  if (shownCount === 0 && filtersActive) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        <EmptyState
          title="No jobs match"
          description="No completed jobs match your search or date filter."
          action={
            <Button variant="command" size="lg" className="text-mobile-body" onClick={onClearFilters}>
              Clear filters
            </Button>
          }
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 px-4 py-3">
      {completedGroups.map((g) => (
        <section key={g.day || 'undated'} aria-label={dayLabel(g.day)}>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
              {dayLabel(g.day)}
            </h2>
            <span className="rounded-full bg-[var(--color-warm-border)]/60 px-2 py-0.5 text-mobile-label font-semibold tabular-nums text-neutral-600">
              {g.cards.length}
            </span>
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {g.cards.map((a) => (
              // One card PER VISIT of the same job — suffix the visit
              // number so clone keys stay unique.
              <li key={a.type === 'DETAILING' ? `${a.id}-${a.assignedPairSeq ?? 0}` : a.id}>
                <AssignmentCard assignment={a} completedView queueState={cardQueueState(a, byJob)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
