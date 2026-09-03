'use client';

import { useQuery } from '@tanstack/react-query';
import type { DetailingResponse } from './types';

/** The date-scoped planner board query plus the slices the page renders from. */
export function useDetailingBoard(date: string, picFilter: string, search: string) {
  const queryParams = new URLSearchParams({
    date,
    ...(picFilter && { pic: picFilter }),
    ...(search && { q: search }),
  }).toString();

  const { data, isLoading, isError, isFetching, refetch } = useQuery<DetailingResponse>({
    queryKey: ['detailing', date, picFilter, search],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?${queryParams}`);
      if (!res.ok) throw new Error('Failed to load');
      return res.json();
    },
    refetchInterval: 15_000,
    staleTime: 5_000,
  });

  const detail = data?.data;
  return {
    isLoading,
    isError,
    isFetching,
    refetch,
    detail,
    summary: detail?.summary,
    pics: detail?.pics ?? [],
    /** Today's completed / ready-to-return jobs. */
    returned: detail?.returned ?? [],
  };
}
