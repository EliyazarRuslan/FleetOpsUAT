'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { MaximoSyncSummary } from '@/server/maximo/summary';

const ENDPOINT = '/api/settings/maximo-sync';
const QUERY_KEY = ['settings', 'maximo-sync'] as const;
const UNAVAILABLE = 'Maximo sync status is unavailable.';
const RETRY_FAILED = 'The retry could not be requested.';

/** A 404 means the sync is switched off (or not set up) here — an expected state, not an error. */
export type MaximoSyncResult = { kind: 'off' } | { kind: 'ready'; summary: MaximoSyncSummary };

interface Body { success?: boolean; data?: MaximoSyncSummary; error?: string }

async function readBody(res: Response): Promise<Body> {
  return (await res.json().catch(() => ({}))) as Body;
}

async function loadSummary(): Promise<MaximoSyncResult> {
  const res = await fetch(ENDPOINT).catch(() => null);
  if (!res) throw new Error(UNAVAILABLE);
  if (res.status === 404) return { kind: 'off' };
  const body = await readBody(res);
  if (!res.ok || !body.success || !body.data) throw new Error(body.error ?? UNAVAILABLE);
  return { kind: 'ready', summary: body.data };
}

async function requeue(workshopJobId: string): Promise<void> {
  const res = await fetch(`${ENDPOINT}/retry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workshopJobId }),
  }).catch(() => null);
  if (!res) throw new Error(RETRY_FAILED);
  const body = await readBody(res);
  if (!res.ok || !body.success) throw new Error(body.error ?? RETRY_FAILED);
}

export function useMaximoSync() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: loadSummary });
  const retry = useMutation({
    mutationFn: requeue,
    onSuccess: () => {
      toast.success('Queued again');
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : RETRY_FAILED),
  });
  return {
    query,
    retry: retry.mutate,
    /** The job whose retry request is in flight, if any. */
    retryingJobId: retry.isPending ? retry.variables : null,
  };
}
