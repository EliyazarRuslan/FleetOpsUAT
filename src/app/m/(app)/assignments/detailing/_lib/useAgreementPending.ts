'use client';

/**
 * What this phone still has queued for a job's agreement ('sign' | 'unable'),
 * kept live: the first answer is read straight from IndexedDB (so the screen
 * can wait for it — `ready`), and every change to this job's queued agreement
 * writes in the shared queue snapshot (sent on reconnect, set aside on a
 * conflict, newly queued) reads it again. When a write leaves the queue the
 * agreement itself is re-read (with signal) so the server's answer shows.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { pendingSigningFor, queuedSigningItems } from './agreementOfflineSign';
import { agreementQueryKey } from './prefetchSigning';

export type AgreementPending = 'sign' | 'unable' | null;

export const agreementPendingKey = (assignmentId: string) => ['agreement-signing-pending', assignmentId] as const;

export function useAgreementPending(assignmentId: string): { pending: AgreementPending; ready: boolean } {
  const queryClient = useQueryClient();
  const query = useQuery<AgreementPending>({
    queryKey: agreementPendingKey(assignmentId),
    queryFn: () => pendingSigningFor(assignmentId),
    enabled: assignmentId !== '',
    networkMode: 'always',
  });
  const { items, online } = useOfflineQueue();
  const queuedHere = assignmentId === '' ? 0 : queuedSigningItems(items, assignmentId).length;
  const last = useRef<number | null>(null);

  useEffect(() => {
    const before = last.current;
    last.current = queuedHere;
    if (before === null || before === queuedHere || assignmentId === '') return;
    void queryClient.invalidateQueries({ queryKey: agreementPendingKey(assignmentId) });
    if (queuedHere < before && online) {
      void queryClient.invalidateQueries({ queryKey: agreementQueryKey(assignmentId) });
    }
  }, [queuedHere, online, assignmentId, queryClient]);

  return { pending: query.data ?? null, ready: assignmentId === '' || !query.isPending };
}
