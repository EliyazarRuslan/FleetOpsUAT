'use client';

import { cn } from '@/lib/utils';
import { TONE_NOTICE } from '@/components/mobile/kit/tone';
import { AgreementLink } from '../../assignments/detailing/_components/AgreementLinks';
import { AGREEMENT_SIGN_REASON } from '../../assignments/detailing/_lib/nextAction';
import type { RentalAgreement } from '../_lib/useRentalAgreement';

export const RENTAL_SIGN_QUEUED = 'Signature saved on this phone — it uploads before the hand-out.';
export const RENTAL_SIGN_OTHER = "The CCR on this job's handover gets it signed, or ask the office.";
export const RENTAL_SIGN_NO_JOB = "Open this car's job from Jobs to get it signed.";

/** Rentals lane: the customer signs the rental agreement before the car is handed out. */
export default function RentalAgreementNotice({ jobId, agreement, required = false }: {
  jobId: string;
  agreement: Pick<RentalAgreement, 'toSign' | 'pending'> & { canSign?: boolean };
  /** The server refused the hand-out for the agreement (overrides a stale local copy). */
  required?: boolean;
}) {
  if (!jobId && !required) return null;
  if (jobId && agreement.pending === 'sign' && !required) {
    return (
      <div role="status" className={cn('flex flex-col gap-1 rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.info)}>
        <p>{RENTAL_SIGN_QUEUED}</p>
        <AgreementLink target={{ assignmentId: jobId, from: 'rentals' }} label="Can't get signature" />
      </div>
    );
  }
  if (!agreement.toSign && !required) return null;
  return (
    <div role="alert" className={cn('flex flex-col gap-1 rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.warning)}>
      <p className="font-medium">{AGREEMENT_SIGN_REASON}</p>
      {!jobId && <p>{RENTAL_SIGN_NO_JOB}</p>}
      {jobId && agreement.canSign !== false && <AgreementLink target={{ assignmentId: jobId, from: 'rentals' }} />}
      {jobId && agreement.canSign === false && <p>{RENTAL_SIGN_OTHER}</p>}
    </div>
  );
}
