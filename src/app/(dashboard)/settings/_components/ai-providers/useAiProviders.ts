'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { AiProviderType, AiProvidersAdminView, AiProviderView, AiUsage, ProbeResultView } from './types';

export const AI_PROVIDERS_QUERY_KEY = ['settings', 'ai-providers'] as const;

/** A failed request; `test` is set when the server ran a connection test (422/409). */
export class AiProvidersApiError extends Error {
  constructor(message: string, public status: number, public test: ProbeResultView | null) {
    super(message);
  }
}

interface Envelope<T> {
  success?: boolean;
  data?: T & { test?: ProbeResultView };
  error?: string;
}

async function readEnvelope<T>(res: Response): Promise<Envelope<T> | null> {
  return (await res.json().catch(() => null)) as Envelope<T> | null;
}

function apiError<T>(json: Envelope<T> | null, status: number): AiProvidersApiError {
  return new AiProvidersApiError(json?.error ?? 'Request failed. Try again.', status, json?.data?.test ?? null);
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    cache: 'no-store',
  });
  // Error bodies still carry the message and any connection-test result (422/409).
  if (!res.ok) throw apiError(await readEnvelope<T>(res), res.status);
  const json = await readEnvelope<T>(res);
  if (!json?.success || json.data === undefined) throw apiError(json, res.status);
  return json.data;
}

export function useAiProvidersQuery() {
  return useQuery<AiProvidersAdminView>({
    queryKey: AI_PROVIDERS_QUERY_KEY,
    queryFn: () => api<AiProvidersAdminView>('/api/settings/ai-providers'),
    staleTime: 30_000,
  });
}

export interface ProviderFormPayload {
  name: string;
  type: AiProviderType;
  endpoint: string;
  /** Blank on edit keeps the stored key (unless endpoint/type changed). */
  apiKey: string;
  modelId: string;
  displayAlias: string;
}

/**
 * Test-and-save. Deliberately a plain function, not a useMutation: mutation
 * state would keep the API key in the React Query cache.
 */
export async function saveProvider(
  payload: ProviderFormPayload,
  existing: Pick<AiProviderView, 'id' | 'rowVersion'> | null,
): Promise<{ provider: AiProviderView; test: ProbeResultView }> {
  const body = existing ? { ...payload, expectedRowVersion: existing.rowVersion } : payload;
  return api(existing ? `/api/settings/ai-providers/${existing.id}` : '/api/settings/ai-providers', {
    method: existing ? 'PUT' : 'POST',
    body: JSON.stringify(body),
  });
}

export function useAiProviderMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: AI_PROVIDERS_QUERY_KEY });

  const retest = useMutation<{ test: ProbeResultView }, AiProvidersApiError, string>({
    mutationFn: (id) => api(`/api/settings/ai-providers/${id}/test`, { method: 'POST' }),
    onSuccess: ({ test }) => {
      if (test.ok) toast.success(test.message, 5000);
      else toast.error(`Test failed: ${test.message}`, 6000);
    },
    onError: (err) => toast.error(err.message, 6000),
    onSettled: refresh,
  });

  const remove = useMutation<{ id: string }, AiProvidersApiError, AiProviderView>({
    mutationFn: (p) => api(`/api/settings/ai-providers/${p.id}`, { method: 'DELETE' }),
    onSuccess: (_d, p) => toast.success(`Deleted "${p.name}"`),
    onError: (err) => toast.error(err.message),
    onSettled: refresh,
  });

  const assign = useMutation<AiProvidersAdminView, AiProvidersApiError, { usage: AiUsage; providerId: string | null }>({
    mutationFn: ({ usage, providerId }) =>
      api(`/api/settings/ai-provider-assignments/${usage}`, { method: 'PUT', body: JSON.stringify({ providerId }) }),
    onSuccess: (view) => {
      qc.setQueryData(AI_PROVIDERS_QUERY_KEY, view);
      toast.success('Assignment saved');
    },
    onError: (err) => toast.error(err.message),
    onSettled: refresh,
  });

  return { retest, remove, assign, refresh };
}
