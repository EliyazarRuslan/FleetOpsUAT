'use client';

import { useCallback } from 'react';
import CompletedFilterBar from '@/components/mobile/CompletedFilterBar';
import { EMPTY_COMPLETED_FILTER, type CompletedFilter } from '@/lib/mobile/completedFilter';
import type { CompletedSegment } from '@/lib/mobile/routes';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import AssignmentsBody from '../../assignments/_components/AssignmentsBody';
import { useAssignmentsList } from '../../assignments/useAssignmentsList';
import CompletedShell from './CompletedShell';

interface CompletedJobsProps {
  filter: CompletedFilter;
  onFilter: (next: CompletedFilter) => void;
  onSegment: (segment: CompletedSegment) => void;
}

/**
 * Jobs segment — finished visits: search + day filter, per-day groups, the
 * same cards and honest empty / error / offline states the Jobs screen's
 * Completed tab had (same feed, same cache key).
 */
export default function CompletedJobs({ filter, onFilter, onSegment }: CompletedJobsProps) {
  const { online } = useOfflineQueue();
  const {
    assignments,
    isLoading,
    isFetching,
    isError,
    errorMessage,
    refetch,
    unauthorized,
    completedGroups,
    shownCount,
    filtersActive,
    checkedAt,
  } = useAssignmentsList('completed', filter);

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);
  const clearFilters = useCallback(() => onFilter(EMPTY_COMPLETED_FILTER), [onFilter]);

  const total = assignments?.length ?? 0;
  const showFilters = !isLoading && !isError && total > 0;

  return (
    <CompletedShell
      segment="jobs"
      onSegment={onSegment}
      refreshLabel="Refresh completed jobs"
      onRefresh={handleRefresh}
      isFetching={isFetching}
      isLoading={isLoading}
      unauthorized={unauthorized}
    >
      {showFilters && (
        <CompletedFilterBar filter={filter} onChange={onFilter} shown={shownCount} total={total} />
      )}

      <div className="flex flex-1 flex-col overflow-y-auto">
        <AssignmentsBody
          tab="completed"
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          assignments={assignments}
          completedGroups={completedGroups}
          shownCount={shownCount}
          filtersActive={filtersActive}
          checkedAt={checkedAt}
          online={online}
          onRefresh={handleRefresh}
          onClearFilters={clearFilters}
        />
      </div>
    </CompletedShell>
  );
}
