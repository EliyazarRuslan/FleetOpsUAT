'use client';

import { useMemo } from 'react';
import AssignmentCard from '@/components/mobile/AssignmentCard';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { dayLabel, type CompletedDayGroup } from '@/lib/mobile/completedFilter';
import { showsOnAssignmentsTab } from '@/lib/mobile/assignmentVisibility';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { queuedAssignmentKeys } from '@/lib/offline/queueDescribe';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';
import type { AssignmentTab } from '../useAssignmentsList';

/** True when a queued offline write targets this card's job. Checks the
 *  primary `id` plus, for detailing cards, `dispatchId` — a queued write's
 *  body/url may reference the job by either id. */
function isPendingSync(a: AssignmentCardType, keys: Set<string>): boolean {
  if (keys.has(a.id)) return true;
  if ('dispatchId' in a && typeof a.dispatchId === 'string' && keys.has(a.dispatchId)) {
    return true;
  }
  return false;
}

interface AssignmentsBodyProps {
  tab: AssignmentTab;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string;
  assignments: AssignmentCardType[] | undefined;
  completedGroups: CompletedDayGroup[];
  shownCount: number;
  filtersActive: boolean;
  onRefresh: () => void;
  onClearFilters: () => void;
}

/** Scrollable body of the assignments screen: spinner / error / empty / list. */
export default function AssignmentsBody({
  tab,
  isLoading,
  isError,
  errorMessage,
  assignments,
  completedGroups,
  shownCount,
  filtersActive,
  onRefresh,
  onClearFilters,
}: AssignmentsBodyProps) {
  const { items } = useOfflineQueue();
  const pendingKeys = useMemo(() => queuedAssignmentKeys(items), [items]);

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }
  if (isError) {
    return <LoadErrorState message={errorMessage} onRetry={onRefresh} />;
  }
  if (!assignments || assignments.length === 0) {
    return <NoAssignmentsState tab={tab} onRefresh={onRefresh} />;
  }
  if (tab === 'completed') {
    return (
      <CompletedList
        groups={completedGroups}
        shownCount={shownCount}
        filtersActive={filtersActive}
        onClearFilters={onClearFilters}
        pendingKeys={pendingKeys}
      />
    );
  }
  return <ActiveList assignments={assignments} pendingKeys={pendingKeys} />;
}

function LoadErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <EmptyState
        tone="error"
        title="Could not load assignments"
        description={message}
        action={
          <Button variant="command" size="sm" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    </div>
  );
}

function NoAssignmentsState({ tab, onRefresh }: { tab: AssignmentTab; onRefresh: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
      <EmptyState
        title={tab === 'completed' ? 'No completed jobs' : 'No assignments'}
        description={
          tab === 'completed'
            ? 'You have no completed jobs yet. Tap refresh to check again.'
            : 'You have no assignments right now. Tap refresh to check again.'
        }
        action={
          <Button variant="command" size="sm" onClick={onRefresh}>
            Refresh
          </Button>
        }
      />
    </div>
  );
}

function CompletedList({
  groups,
  shownCount,
  filtersActive,
  onClearFilters,
  pendingKeys,
}: {
  groups: CompletedDayGroup[];
  shownCount: number;
  filtersActive: boolean;
  onClearFilters: () => void;
  pendingKeys: Set<string>;
}) {
  if (shownCount === 0 && filtersActive) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
        <EmptyState
          title="No jobs match"
          description="No completed jobs match your search or date filter."
          action={
            <Button variant="command" size="sm" onClick={onClearFilters}>
              Clear filters
            </Button>
          }
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 px-4 py-3">
      {groups.map((g) => (
        <section key={g.day || 'undated'} aria-label={dayLabel(g.day)}>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-neutral-500">
              {dayLabel(g.day)}
            </h2>
            <span className="rounded-full bg-[var(--color-warm-border)]/60 px-2 py-0.5 text-2xs font-semibold tabular-nums text-neutral-600">
              {g.cards.length}
            </span>
          </div>
          <ul className="flex flex-col gap-3">
            {g.cards.map((a) => (
              // One card PER VISIT of the same job — suffix the visit
              // number so clone keys stay unique.
              <li key={a.type === 'DETAILING' ? `${a.id}-${a.assignedPairSeq ?? 0}` : a.id}>
                <AssignmentCard assignment={a} pendingSync={isPendingSync(a, pendingKeys)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ActiveList({
  assignments,
  pendingKeys,
}: {
  assignments: AssignmentCardType[];
  pendingKeys: Set<string>;
}) {
  return (
    <ul className="flex flex-col gap-3 px-4 py-3">
      {assignments.flatMap((a) =>
        // Shared with the "Active" stat above — see assignmentVisibility.
        showsOnAssignmentsTab(a) ? (
          <li key={a.id}>
            <AssignmentCard assignment={a} pendingSync={isPendingSync(a, pendingKeys)} />
          </li>
        ) : [],
      )}
    </ul>
  );
}
