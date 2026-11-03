'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchAllWorkshopJobs, type AllWorkshopJobs } from './workshopFetch';

export const WORKSHOP_PAGE_SIZE = 50;

async function checkedJson<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok || body.success === false) throw new Error(body.error || `Request failed (${response.status})`);
  return body as T;
}

/**
 * The full workshop list for a search (active jobs only without one) plus the
 * row PATCH. Status filter, sort, grouping and paging happen on the client
 * over every result — see workshopList.ts.
 */
export function useWorkshopQueue(search: string) {
  const client = useQueryClient();
  const query = useQuery<AllWorkshopJobs>({
    queryKey: ['workshop', 'all', search],
    queryFn: ({ signal }) => fetchAllWorkshopJobs(search, fetch, signal),
    retry: 1,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const update = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      checkedJson(await fetch(`/api/workshop?id=${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })),
    onSuccess: async () => {
      await Promise.all(['workshop', 'workshop-summary', 'fleet', 'command-center'].map(key =>
        client.invalidateQueries({ queryKey: [key] })));
    },
  });
  return { query, update };
}
