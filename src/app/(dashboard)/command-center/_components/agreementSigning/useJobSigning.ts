'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Box } from '@/lib/agreementSigning/box';
import type { JobSigning } from './types';

export const signingKey = (jobId: string) => ['agreement-signing', jobId] as const;

const FRIENDLY: Record<string, string> = {
  AGREEMENT_SIGN_BAD_STATE: 'This agreement changed in the meantime. Refresh and try again.',
  AGREEMENT_SIGN_ALREADY_SIGNED: 'The customer has already signed this agreement.',
  AGREEMENT_SIGN_REPLACED: 'This agreement was replaced by a newer PDF.',
  AGREEMENT_SIGN_VOIDED: 'This agreement was voided.',
  AGREEMENT_SIGN_ACTIVE_EXISTS: 'This job already has an active signing.',
};

type Answer = { success?: boolean; error?: string; code?: string; data?: unknown };

async function call(url: string, init?: RequestInit): Promise<Answer> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => ({}))) as Answer;
  if (!res.ok || json.success === false) {
    throw new Error((json.code && FRIENDLY[json.code]) ?? json.error ?? 'Request failed');
  }
  return json;
}

const post = (body?: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

/** The job's signing plus its actions. Every action refreshes the signing and the attachment tiles. */
export function useJobSigning(jobId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const base = `/api/detailing/${encodeURIComponent(jobId)}/agreement-signing`;

  const query = useQuery<JobSigning>({
    queryKey: signingKey(jobId),
    queryFn: async () => (await call(base)).data as JobSigning,
    enabled,
    staleTime: 15_000,
  });

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: signingKey(jobId) }),
    queryClient.invalidateQueries({ queryKey: ['detailing-attachments', jobId] }),
    queryClient.invalidateQueries({ queryKey: ['detailing'] }),
  ]);
  const confirm = useMutation({
    mutationFn: (body: { signPage: number; box: Box }) => call(`${base}/confirm`, post(body)),
    onSuccess: refresh,
  });
  const cancel = useMutation({ mutationFn: () => call(`${base}/cancel`, post()), onSuccess: refresh });
  const voidSigning = useMutation({
    mutationFn: (reason: string) => call(`${base}/void`, post({ reason })),
    onSuccess: refresh,
  });
  const retry = useMutation({ mutationFn: () => call(`${base}/retry-stamp`, post()), onSuccess: refresh });
  const replace = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return call(`${base}/replace`, { method: 'POST', body: form });
    },
    onSuccess: refresh,
  });

  return { query, confirm, cancel, voidSigning, retry, replace };
}
