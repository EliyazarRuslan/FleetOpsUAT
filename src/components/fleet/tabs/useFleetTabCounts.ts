'use client';

import { useQuery } from '@tanstack/react-query';

/**
 * Row counts per Fleet register tab, in one read-only request. Undefined while
 * loading or on error — callers then keep every tab visible.
 */
export function useFleetTabCounts(): Record<string, number> | undefined {
  const { data } = useQuery({
    queryKey: ['fleet-tab-counts'],
    queryFn: async (): Promise<Record<string, number>> => {
      const res = await fetch('/api/fleet/tab-counts');
      if (!res.ok) throw new Error(`Request failed (HTTP ${res.status})`);
      const body = await res.json();
      return body?.data ?? {};
    },
    staleTime: 60_000,
  });
  return data;
}
