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
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json.data as PoolCategory[];
    },
    staleTime: 60_000,
  });
}
