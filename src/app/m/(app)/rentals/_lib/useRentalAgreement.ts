'use client';

/**
 * The rentals lane's view of the rental-agreement gate (D5/D13). There the
 * hand-out (check-out) is the handover, so it waits for the customer's
 * signature like Delivered does on the job form. The server holds the
 * hand-out too (409 AGREEMENT_SIGN_REQUIRED); this only explains it early.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { agreementSigningEnabledInBrowserBundle } from '@/lib/agreementSigning/flag';
import type { AgreementSigningView } from '../../assignments/detailing/_lib/agreementTypes';
import { agreementQueryKey, fetchSigning } from '../../assignments/detailing/_lib/prefetchSigning';
import { useAgreementGate } from '../../assignments/detailing/_lib/useAgreementGate';
import type { AgreementPending } from '../../assignments/detailing/_lib/useAgreementPending';

export interface RentalAgreement {
  /** The agreement awaits a signature and none is queued on this phone. */
  toSign: boolean;
  pending: AgreementPending;
  /** Before the hand-out: send this job's queued sign. 'pending' = still on the phone. */
  beforeHandOut: () => Promise<'clear' | 'pending'>;
  /** The server refused the hand-out: re-read the agreement. */
  recheck: () => void;
}

/** Pure: hold the hand-out only once the server's copy says awaiting (unknown = let the server decide). */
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
  const gate = useAgreementGate(id, enabled);
  const recheck = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: agreementQueryKey(id) })
      .catch((err: unknown) => console.error('[agreement-signing] rentals recheck failed', err));
  }, [id, queryClient]);
  const { beforeDelivered } = gate;
  const beforeHandOut = useCallback(
    async () => (enabled ? beforeDelivered() : 'clear' as const),
    [enabled, beforeDelivered],
  );
  return { toSign: enabled && rentalAgreementToSign(view.data, gate.pending), pending: gate.pending, beforeHandOut, recheck };
}
