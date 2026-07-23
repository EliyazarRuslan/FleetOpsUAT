'use client';

import { useQuery } from '@tanstack/react-query';

/** Admin-managed Job Type dropdown options (Settings → Job Types). */
export function useJobTypes(): string[] {
  const { data } = useQuery<{ success: boolean; data: { id: number; label: string }[] }>({
    queryKey: ['job-types'],
    queryFn: async () => {
      const res = await fetch('/api/settings/job-types');
      if (!res.ok) throw new Error('Failed to load job types');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return data?.success ? data.data.map((t) => t.label) : [];
}
