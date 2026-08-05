'use client';

import { useQuery } from '@tanstack/react-query';

export type JobTypeCategory = 'DETAILING' | 'RECOVERY';

/** Admin-managed Job Type dropdown options (Settings → Job Types).
 *  DETAILING feeds the planner Add/Edit forms; RECOVERY feeds the
 *  Recovery/Breakdown flow's own list. */
export function useJobTypes(category: JobTypeCategory = 'DETAILING'): string[] {
  const { data } = useQuery<{ success: boolean; data: { id: number; label: string }[] }>({
    queryKey: ['job-types', category],
    queryFn: async () => {
      const res = await fetch(`/api/settings/job-types?category=${category}`);
      if (!res.ok) throw new Error('Failed to load job types');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return data?.success ? data.data.map((t) => t.label) : [];
}
