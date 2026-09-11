'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkshopJob } from './workshopJobs';

export const WORKSHOP_PAGE_SIZE = 50;
interface QueueResponse {
  success: boolean;
  data: WorkshopJob[];
  meta: { total: number; page: number; limit: number };
}

async function checkedJson<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok || body.success === false) throw new Error(body.error || `Request failed (${response.status})`);
  return body as T;
}

export function useWorkshopQueue(search: string, status: string, page: number) {
  const client = useQueryClient();
  const query = useQuery<QueueResponse>({
    queryKey: ['workshop', search, status, page],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ page: String(page), limit: String(WORKSHOP_PAGE_SIZE) });
      if (search) { params.set('q', search); params.set('includeCompleted', '1'); }
      if (status) params.set('status', status);
      return checkedJson<QueueResponse>(await fetch(`/api/workshop?${params}`, { signal }));
    },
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
