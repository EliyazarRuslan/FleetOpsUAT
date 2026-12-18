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
import { flushSigningFor, pendingSigningFor } from './agreementOfflineSign';
import { agreementQueryKey, fetchSigning } from './prefetchSigning';
import type { AgreementSigningView } from './agreementTypes';

export const agreementPendingKey = (assignmentId: string) => ['agreement-signing-pending', assignmentId] as const;

/** The card's flag, corrected by the phone's own copy of the agreement. Pure. */
export function agreementStillToSign(cardFlag: boolean, view: AgreementSigningView | null | undefined): boolean {
  if (!cardFlag) return false;
  return !view || view.status === 'awaiting';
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
  const pending = useQuery<'sign' | 'unable' | null>({
    queryKey: agreementPendingKey(assignmentId),
    queryFn: () => pendingSigningFor(assignmentId),
    enabled: assignmentId !== '',
    networkMode: 'always',
  });
  const pendingNow = pending.data ?? null;

  const beforeDelivered = useCallback(async (): Promise<'clear' | 'pending'> => {
    if (!pendingNow) return 'clear';
    const result = await flushSigningFor(assignmentId);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: agreementPendingKey(assignmentId) }),
      queryClient.invalidateQueries({ queryKey: agreementQueryKey(assignmentId) }),
    ]);
    return result;
  }, [pendingNow, assignmentId, queryClient]);

  return { toSign: agreementStillToSign(cardFlag, view.data), pending: pendingNow, beforeDelivered };
}
