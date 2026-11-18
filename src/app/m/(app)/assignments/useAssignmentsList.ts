'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import {
  filterCompleted,
  groupByDay,
  hasActiveFilter,
  EMPTY_COMPLETED_FILTER,
  type CompletedDayGroup,
  type CompletedFilter,
} from '@/lib/mobile/completedFilter';
import type { AssignmentCard } from '@/lib/mobile/types';

/** Which feed a screen shows: Jobs = 'active', Completed jobs → Jobs = 'completed'. */
export type AssignmentTab = 'active' | 'completed';

export interface AssignmentsList {
  assignments: AssignmentCard[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  /** Load error text — empty string until an error lands. */
  errorMessage: string;
  refetch: () => void;
  /** Session is gone (401) — the page bounces to login. */
  unauthorized: boolean;
  /** Completed feed: filtered cards bucketed per day (empty on the active feed). */
  completedGroups: CompletedDayGroup[];
  /** Cards surviving the completed filter. */
  shownCount: number;
  filtersActive: boolean;
  /** When the server last answered for this feed (ms; 0 = never this session). */
  checkedAt: number;
}

/**
 * Assignments feed for the mobile list screens — the active queue (Jobs) or
 * the completed one (Completed jobs), plus the completed search/date
 * filtering and per-day grouping.
 */
export function useAssignmentsList(
  tab: AssignmentTab,
  filter: CompletedFilter = EMPTY_COMPLETED_FILTER,
): AssignmentsList {
  const query = useQuery<AssignmentCard[], Error>({
    queryKey: tab === 'active' ? ['mobile-assignments'] : ['mobile-assignments', 'completed'],
    queryFn: ({ signal }) =>
      mobileApi.get<AssignmentCard[]>(
        tab === 'active'
          ? '/api/mobile/assignments'
          : '/api/mobile/assignments?completed=1',
        signal,
      ),
    staleTime: 30_000,
    retry: (count, err) => {
      // Don't retry 401 — the session is gone; redirect to login instead.
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });
  const { data: assignments, isLoading, isFetching, isError, error, refetch, dataUpdatedAt } = query;

  // Completed feed: apply filters, then bucket into per-day groups with a
  // sticky date header — the flat 20-card list was unscannable.
  const completedGroups = useMemo(() => {
    if (tab !== 'completed' || !assignments) return [];
    return groupByDay(filterCompleted(assignments, filter));
  }, [tab, assignments, filter]);
  const shownCount = completedGroups.reduce((n, g) => n + g.cards.length, 0);

  return {
    assignments,
    isLoading,
    isFetching,
    isError,
    errorMessage: error?.message ?? '',
    refetch,
    unauthorized: isError && error instanceof MobileApiError && error.status === 401,
    completedGroups,
    shownCount,
    filtersActive: hasActiveFilter(filter),
    checkedAt: dataUpdatedAt,
  };
}
