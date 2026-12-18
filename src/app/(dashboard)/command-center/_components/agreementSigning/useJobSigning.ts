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

/** Error carrying the route's code, so callers can react to a stale state. */
export class SigningRequestError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = 'SigningRequestError';
  }
}

async function readAnswer(res: Response, url: string): Promise<Answer> {
  try {
    return (await res.json()) as Answer;
  } catch (err) {
    console.error('[agreement-signing] unreadable response', { url, status: res.status }, err);
    return {};
  }
}

/** Only `{ success: true }` counts: a 200 with an HTML page (proxy, sign-in) is a failure. */
export async function call(url: string, init?: RequestInit): Promise<Answer> {
  const res = await fetch(url, init);
  const json = await readAnswer(res, url);
  if (!res.ok || json.success !== true) {
    const message = (json.code && FRIENDLY[json.code]) ?? json.error ?? 'Request failed';
    throw new SigningRequestError(message, json.code);
  }
  return json;
}

const post = (body?: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

/** The job's signing plus its actions. Every action refreshes the signing and the attachment tiles. */
export function useJobSigning(jobId: string, enabled = true) {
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
  // A stale-state conflict means the buttons are out of date: refresh them too.
  const onError = (err: unknown) => {
    if (err instanceof SigningRequestError && err.code === 'AGREEMENT_SIGN_BAD_STATE') void refresh();
  };
  const confirm = useMutation({
    mutationFn: (body: { signPage: number; box: Box }) => call(`${base}/confirm`, post(body)),
    onSuccess: refresh,
    onError,
  });
  const cancel = useMutation({
    mutationFn: () => call(`${base}/cancel`, post()),
    onSuccess: () => {
      // Drop the cancelled signing at once so no stale placement can reopen.
      queryClient.setQueryData<JobSigning | undefined>(signingKey(jobId), old => (old ? { ...old, active: null, placement: null } : old));
      return refresh();
    },
    onError,
  });
  const voidSigning = useMutation({
    mutationFn: (reason: string) => call(`${base}/void`, post({ reason })),
    onSuccess: refresh,
    onError,
  });
  const retry = useMutation({ mutationFn: () => call(`${base}/retry-stamp`, post()), onSuccess: refresh, onError });
  const replace = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const json = await call(`${base}/replace`, { method: 'POST', body: form });
      return (json.data ?? {}) as { id?: string };
    },
    onSuccess: refresh,
    onError,
  });

  return { query, confirm, cancel, voidSigning, retry, replace };
}
