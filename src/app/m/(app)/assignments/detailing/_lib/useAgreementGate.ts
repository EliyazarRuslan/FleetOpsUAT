'use client';

/**
 * The job page's view of the rental-agreement gate on Delivered (D5/D13).
 *
 * `toSign`: the card says an agreement awaits this CCR's signature, unless
 * the phone already knows better (its copy of the agreement is signed or
 * marked can't-sign — the card can be stale right after the sign screen).
 * `pending`: a sign / can't-sign for this job still queued on the phone;
 * Delivered is then allowed and sends it first (`beforeDelivered`).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { flushSigningFor } from './agreementOfflineSign';
import { agreementPendingKey, useAgreementPending } from './useAgreementPending';
import { agreementQueryKey, fetchSigning } from './prefetchSigning';
import type { AgreementSigningView } from './agreementTypes';

/** The card's flag, corrected by the phone's own copy of the agreement. Pure. */
export function agreementStillToSign(cardFlag: boolean, view: AgreementSigningView | null | undefined): boolean {
  if (!cardFlag) return false;
  // undefined = not read yet (trust the card); null = the server says there is no agreement.
  if (view === undefined) return true;
  return view !== null && view.status === 'awaiting';
}

export interface AgreementGate {
  toSign: boolean;
  pending: 'sign' | 'unable' | null;
  /** Before the Delivered post: push this job's queued agreement writes. 'pending' = still on the phone. */
  beforeDelivered: () => Promise<'clear' | 'pending'>;
}

export function useAgreementGate(assignmentId: string, cardFlag: boolean): AgreementGate {
  const queryClient = useQueryClient();
  const view = useQuery<AgreementSigningView | null, Error>({
    queryKey: agreementQueryKey(assignmentId),
    queryFn: ({ signal }) => fetchSigning(assignmentId, signal),
    enabled: cardFlag && assignmentId !== '',
  });
  const pendingNow = useAgreementPending(assignmentId).pending;

  // Always asks the queue itself (one IndexedDB read when nothing is queued) — never a cached answer.
  const beforeDelivered = useCallback(async (): Promise<'clear' | 'pending'> => {
    const result = await flushSigningFor(assignmentId);
    await queryClient.invalidateQueries({ queryKey: agreementPendingKey(assignmentId) });
    if (result === 'clear') {
      // The server's answer, in the background: Delivered does not wait for it.
      void queryClient.invalidateQueries({ queryKey: agreementQueryKey(assignmentId) })
        .catch((err: unknown) => console.error('[agreement-signing] view refresh failed', err));
    }
    return result;
  }, [assignmentId, queryClient]);

  return { toSign: agreementStillToSign(cardFlag, view.data), pending: pendingNow, beforeDelivered };
}
