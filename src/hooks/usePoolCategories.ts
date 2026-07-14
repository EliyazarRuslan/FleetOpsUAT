'use client';

import { useQuery } from '@tanstack/react-query';

export interface PoolCategory {
  name: string;
  count: number;
  managed: boolean;
}

/** Managed Replacement Pool categories (allocation bands) + live counts. */
export function usePoolCategories() {
  return useQuery<PoolCategory[]>({
    queryKey: ['pool-categories'],
    queryFn: async () => {
      const res = await fetch('/api/pool-categories');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json.data as PoolCategory[];
    },
    staleTime: 60_000,
  });
}
