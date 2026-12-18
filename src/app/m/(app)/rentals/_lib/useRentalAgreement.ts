'use client';

/**
 * The rentals lane's view of the rental-agreement gate (D5/D13). There the
 * hand-out (check-out) is the handover, so it waits for the customer's
 * signature like Delivered does on the job form. The server holds the
 * hand-out too (409 AGREEMENT_SIGN_REQUIRED); this explains it early, keeps
 * the pages for signing without signal, and sends a queued sign first.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { agreementSigningEnabledInBrowserBundle } from '@/lib/agreementSigning/flag';
import type { AgreementSigningView } from '../../assignments/detailing/_lib/agreementTypes';
import { flushSigningFor } from '../../assignments/detailing/_lib/agreementOfflineSign';
import { agreementQueryKey, fetchSigning, prefetchSigningPages } from '../../assignments/detailing/_lib/prefetchSigning';
import {
  agreementPendingKey, useAgreementPending, type AgreementPending,
} from '../../assignments/detailing/_lib/useAgreementPending';

export interface RentalAgreement {
  /** The agreement awaits a signature and none is queued on this phone. */
  toSign: boolean;
  /** This phone's user may sign it (else someone else on the job must). True until the agreement is read. */
  canSign: boolean;
  pending: AgreementPending;
  /** When the phone last read the agreement (0 = never): a later read supersedes a server 409. */
  dataUpdatedAt: number;
  /** Before the hand-out: send this job's queued sign. 'pending' = still on the phone. */
  beforeHandOut: () => Promise<'clear' | 'pending'>;
  /** The server refused the hand-out: re-read the agreement. */
  recheck: () => void;
}

/** Hold for any awaiting agreement, like the server's plate check — whoever may sign it. */
export function rentalAgreementToSign(view: AgreementSigningView | null | undefined, pending: AgreementPending): boolean {
  return pending === null && view?.status === 'awaiting';
}

export function useRentalAgreement(jobId: string): RentalAgreement {
  const enabled = jobId !== '' && agreementSigningEnabledInBrowserBundle();
  const id = enabled ? jobId : '';
  const queryClient = useQueryClient();
  const view = useQuery<AgreementSigningView | null, Error>({
    queryKey: agreementQueryKey(id),
    queryFn: ({ signal }) => fetchSigning(id, signal),
    enabled,
  });
  const { pending } = useAgreementPending(id);

  // The card opens Rentals, not the job form, so the pages are kept from here (spec CCR #2).
  const awaiting = view.data?.status === 'awaiting' ? view.data : null;
  useEffect(() => {
    if (!awaiting) return;
    void prefetchSigningPages(awaiting, id)
      .catch((err: unknown) => console.error('[agreement-signing] rentals page prefetch failed', err));
  }, [awaiting, id]);

  const recheck = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: agreementQueryKey(id) })
      .catch((err: unknown) => console.error('[agreement-signing] rentals recheck failed', err));
  }, [id, queryClient]);

  // Always asks the queue itself — never a cached answer.
  const beforeHandOut = useCallback(async (): Promise<'clear' | 'pending'> => {
    if (!enabled) return 'clear';
    const result = await flushSigningFor(id);
    await queryClient.invalidateQueries({ queryKey: agreementPendingKey(id) });
    if (result === 'clear') recheck();
    return result;
  }, [enabled, id, queryClient, recheck]);

  return {
    toSign: enabled && rentalAgreementToSign(view.data, pending),
    canSign: view.data?.canSign !== false,
    pending: enabled ? pending : null,
    dataUpdatedAt: view.dataUpdatedAt,
    beforeHandOut,
    recheck,
  };
}
