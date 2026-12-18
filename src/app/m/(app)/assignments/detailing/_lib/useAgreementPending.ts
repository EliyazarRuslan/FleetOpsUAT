'use client';

/**
 * What this phone still has queued for a job's agreement ('sign' | 'unable'),
 * kept live. The answer is read straight from IndexedDB — fresh on every
 * mount (never a cached answer from another screen), re-read on each change
 * of this job's agreement writes in the shared queue snapshot, and every 5 s
 * while something is queued (a write can be sent or set aside before the
 * snapshot ever saw it). When the queued write is gone, the agreement itself
 * is re-read (with signal) so the server's answer shows.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { pendingSigningFor, queuedSigningItems } from './agreementOfflineSign';
import { agreementQueryKey } from './prefetchSigning';

export type AgreementPending = 'sign' | 'unable' | null;

export const agreementPendingKey = (assignmentId: string) => ['agreement-signing-pending', assignmentId] as const;

export const PENDING_POLL_MS = 5_000;

export function useAgreementPending(assignmentId: string): { pending: AgreementPending; ready: boolean } {
  const queryClient = useQueryClient();
  const query = useQuery<AgreementPending>({
    queryKey: agreementPendingKey(assignmentId),
    queryFn: () => pendingSigningFor(assignmentId),
    enabled: assignmentId !== '',
    networkMode: 'always',
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (q) => (q.state.data ? PENDING_POLL_MS : false),
  });
  const { items, online } = useOfflineQueue();
  const queuedHere = assignmentId === '' ? 0 : queuedSigningItems(items, assignmentId).length;
  const pending = query.data ?? null;

  // A change in the shared snapshot for this job: read the queue again.
  const lastCount = useRef<{ id: string; count: number } | null>(null);
  useEffect(() => {
    const before = lastCount.current;
    lastCount.current = { id: assignmentId, count: queuedHere };
    if (!before || before.id !== assignmentId || before.count === queuedHere || assignmentId === '') return;
    void queryClient.invalidateQueries({ queryKey: agreementPendingKey(assignmentId) });
  }, [queuedHere, assignmentId, queryClient]);

  // The queued write left the queue (sent, or set aside): show the server's answer.
  const lastPending = useRef<{ id: string; pending: AgreementPending } | null>(null);
  useEffect(() => {
    const before = lastPending.current;
    lastPending.current = { id: assignmentId, pending };
    if (!before || before.id !== assignmentId || !before.pending || pending || !online) return;
    void queryClient.invalidateQueries({ queryKey: agreementQueryKey(assignmentId) });
  }, [pending, online, assignmentId, queryClient]);

  return { pending, ready: assignmentId === '' || !query.isPending };
}
