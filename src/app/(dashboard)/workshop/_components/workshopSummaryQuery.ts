'use client';

import { useQuery } from '@tanstack/react-query';

/** Shared cache key for GET /api/workshop/summary (the overview band and the export count). */
export const WORKSHOP_SUMMARY_KEY = ['workshop-summary'] as const;

export async function fetchWorkshopSummary<T>(): Promise<T> {
  const res = await fetch('/api/workshop/summary');
  if (!res.ok) throw new Error(`Failed to load workshop summary (${res.status})`);
  return res.json() as Promise<T>;
}

interface SummaryCounts {
  data?: { byStatus?: { status: string; count: number }[] };
}

/**
 * Jobs the workshop export covers (every non-cancelled job, any status), from
 * the summary's status mix — undefined until it loads, so the export never
 * shows a wrong "nothing to export".
 */
export function useWorkshopJobCount(): number | undefined {
  const { data } = useQuery<SummaryCounts, Error, number>({
    queryKey: WORKSHOP_SUMMARY_KEY,
    queryFn: () => fetchWorkshopSummary<SummaryCounts>(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    select: (d) => (d.data?.byStatus ?? []).reduce((sum, s) => sum + s.count, 0),
  });
  return data;
}
