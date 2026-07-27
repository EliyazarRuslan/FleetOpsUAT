'use client';

import { useQuery } from '@tanstack/react-query';

/** Admin-managed Workshop suggestion list (Settings → Workshops). */
export function useWorkshops(): string[] {
  const { data } = useQuery<{ success: boolean; data: { id: number; label: string }[] }>({
    queryKey: ['workshops'],
    queryFn: async () => {
      const res = await fetch('/api/settings/workshops');
      if (!res.ok) throw new Error('Failed to load workshops');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return data?.success ? data.data.map((w) => w.label) : [];
}
