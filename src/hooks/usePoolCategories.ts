'use client';

import { useQuery } from '@tanstack/react-query';

export interface PoolCategory {
  name: string;
  count: number;
  managed: boolean;
}

/**
 * Managed categories + live counts for a scope.
 *   'pool'  → Replacement Pool allocation bands
 *   AVAILABLE / LOUST / CLOSE_RENTAL → availability tab category bands
 */
export function usePoolCategories(scope: string = 'pool') {
  return useQuery<PoolCategory[]>({
    queryKey: ['pool-categories', scope],
    queryFn: async () => {
      const res = await fetch(`/api/pool-categories?scope=${encodeURIComponent(scope)}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json.data as PoolCategory[];
    },
    staleTime: 60_000,
  });
}
