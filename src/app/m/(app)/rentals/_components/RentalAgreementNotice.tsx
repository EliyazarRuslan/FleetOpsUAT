'use client';

import { cn } from '@/lib/utils';
import { TONE_NOTICE } from '@/components/mobile/kit/tone';
import { AgreementLink } from '../../assignments/detailing/_components/AgreementLinks';
import { AGREEMENT_SIGN_REASON } from '../../assignments/detailing/_lib/nextAction';
import type { RentalAgreement } from '../_lib/useRentalAgreement';

export const RENTAL_SIGN_QUEUED = 'Signature saved on this phone — it uploads before the hand-out.';

/** Rentals lane: the customer signs the rental agreement before the car is handed out. */
export default function RentalAgreementNotice({ jobId, agreement, required = false }: {
  jobId: string;
  agreement: Pick<RentalAgreement, 'toSign' | 'pending'>;
  /** The server refused the hand-out for the agreement (overrides a stale local copy). */
  required?: boolean;
}) {
  if (!jobId) return null;
  if (agreement.pending === 'sign' && !required) {
    return (
      <p role="status" className={cn('rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.info)}>
        {RENTAL_SIGN_QUEUED}
      </p>
    );
  }
  if (!agreement.toSign && !required) return null;
  return (
    <div role="alert" className={cn('flex flex-col gap-1 rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.warning)}>
      <p className="font-medium">{AGREEMENT_SIGN_REASON}</p>
      <AgreementLink target={{ assignmentId: jobId, from: 'rentals' }} />
    </div>
  );
}
