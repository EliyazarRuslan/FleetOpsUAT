'use client';

import { useQuery } from '@tanstack/react-query';

/** Admin-managed Workshop suggestion list (Settings → Workshops).
 *  ACTIVE rows only — INACTIVE workshops stay on file but don't suggest. */
export function useWorkshops(): string[] {
  const { data } = useQuery<{ success: boolean; data: { id: number; label: string; status: string }[] }>({
    queryKey: ['workshops', 'active'],
    queryFn: async () => {
      const res = await fetch('/api/settings/workshops?active=1');
      if (!res.ok) throw new Error('Failed to load workshops');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return data?.success ? data.data.map((w) => w.label) : [];
}
