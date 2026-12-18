'use client';

/**
 * The hand-out form's part of the rental-agreement gate (D5/D6/D13): what holds
 * Confirm hand-out, what the sticky bar says beside it, and what happens before
 * and after the post. A server 409 holds until the phone re-reads the agreement
 * (or, with no job to read, until the plate changes).
 */
import { useState, type ReactNode } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { AgreementLink } from '../../assignments/detailing/_components/AgreementLinks';
import { AGREEMENT_SIGN_REASON } from '../../assignments/detailing/_lib/nextAction';
import { useRentalAgreement, type RentalAgreement } from '../_lib/useRentalAgreement';
import type { RentalMode } from '../_lib/rentalModes';

/** The hand-out answered 409: the customer must sign the rental agreement first. */
export const SIGN_REQUIRED_CODE = 'AGREEMENT_SIGN_REQUIRED';

export interface HandOutAgreement {
  jobId: string;
  agreement: RentalAgreement;
  /** The server refused the last hand-out for the agreement, and nothing newer is known. */
  required: boolean;
  /** Confirm hand-out stays off; the reason for the sticky bar. */
  heldFor: string | undefined;
  /** A queued signature could not upload before the hand-out (Retry / Can't get signature). */
  uploading: boolean;
  /** Where the sign screen opens for this job (null: a by-plate hand-out). */
  target: { assignmentId: string; from: 'rentals' } | null;
  /** Sticky-bar link beside the held button. */
  noteAction: ReactNode;
  /** Before the post: false = stay on the form (queued signature still on the phone). */
  beforePost: () => Promise<boolean>;
  /** After a failed post: true when it was the agreement 409 (handled here). */
  handled: (err: unknown) => boolean;
  /** The CCR typed another plate: forget a 409 that was about the old one. */
  onVehicleChange: () => void;
}

export function useHandOutAgreement(mode: RentalMode, presetJobId: string): HandOutAgreement {
  const jobId = mode === 'check-out' ? presetJobId : '';
  const agreement = useRentalAgreement(jobId);
  // The agreement read the 409 came with; a later read decides instead.
  const [requiredAt, setRequiredAt] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const required = requiredAt !== null && agreement.dataUpdatedAt <= requiredAt;
  const held = required || agreement.toSign;
  const target = jobId ? { assignmentId: jobId, from: 'rentals' as const } : null;

  return {
    jobId,
    agreement,
    required,
    heldFor: held ? AGREEMENT_SIGN_REASON : undefined,
    // A stale 'still uploading' notice must not sit above the sign-again hold.
    uploading: uploading && !held,
    target,
    noteAction: held && target && agreement.canSign ? <AgreementLink target={target} /> : null,
    beforePost: async () => {
      setUploading(false);
      if (!jobId) return true;
      if ((await agreement.beforeHandOut()) === 'clear') return true;
      setUploading(true);
      return false;
    },
    handled: (err) => {
      if (!(err instanceof MobileApiError) || err.code !== SIGN_REQUIRED_CODE) return false;
      setRequiredAt(agreement.dataUpdatedAt);
      agreement.recheck();
      return true;
    },
    onVehicleChange: () => {
      setRequiredAt(null);
      setUploading(false);
    },
  };
}
