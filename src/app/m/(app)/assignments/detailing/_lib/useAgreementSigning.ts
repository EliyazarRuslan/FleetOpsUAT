'use client';

/**
 * The sign screen's data: the agreement (persisted, so it opens offline once
 * prefetched) and what this phone still has queued for it. While a sign's
 * stamp is outstanding the agreement is re-read every 10 s, which also lets
 * the server retry a failed stamp (mobile GET), until the signed PDF exists.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { agreementQueryKey, fetchSigning } from './prefetchSigning';
import type { AgreementSigningView } from './agreementTypes';
import { agreementPendingKey, useAgreementPending } from './useAgreementPending';

export const STAMP_POLL_MS = 10_000;

/** Keep polling while a sign is on the server but its PDF is not ready. */
export function stampPollInterval(view: AgreementSigningView | null | undefined): number | false {
  return view?.status === 'signed' && view.stampStatus !== 'done' ? STAMP_POLL_MS : false;
}

export function useAgreementSigning(assignmentId: string) {
  const queryClient = useQueryClient();
  const signing = useQuery<AgreementSigningView | null, Error>({
    queryKey: agreementQueryKey(assignmentId),
    queryFn: ({ signal }) => fetchSigning(assignmentId, signal),
    enabled: assignmentId !== '',
    refetchInterval: (q) => stampPollInterval(q.state.data),
  });
  const pending = useAgreementPending(assignmentId);
  /** Only the phone's queue (after a write was queued) — no network read that could fail offline. */
  const refreshPending = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: agreementPendingKey(assignmentId) });
  }, [queryClient, assignmentId]);
  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: agreementQueryKey(assignmentId) }),
      queryClient.invalidateQueries({ queryKey: agreementPendingKey(assignmentId) }),
    ]);
  }, [queryClient, assignmentId]);
  /** Put the server's answer to a sign / unable straight into the cached view. */
  const applyStatus = useCallback((status: Partial<AgreementSigningView>) => {
    queryClient.setQueryData<AgreementSigningView | null>(agreementQueryKey(assignmentId), (old) =>
      old ? { ...old, ...status, canSign: false } : old);
  }, [queryClient, assignmentId]);
  return {
    view: signing.data ?? null,
    // Wait for the queue read too: the form must not flash while a sign / unable is queued.
    isLoading: signing.isLoading || !pending.ready,
    error: signing.error,
    dataUpdatedAt: signing.dataUpdatedAt,
    pending: pending.pending,
    refresh,
    refreshPending,
    applyStatus,
  };
}
