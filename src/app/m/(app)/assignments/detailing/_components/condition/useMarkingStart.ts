'use client';

import { useState } from 'react';
import { jobFormKind, jobVoucherType, type JobFacts, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { RentalFamilyId } from '@/lib/vehicleVouchers/families';
import type { VehicleClass, VoucherTypeId } from '@/lib/vehicleVouchers/types';

/** What the block still has to ask before it can start the voucher. */
export type MarkingQuestion = 'term' | 'class' | null;

export interface MarkingStart {
  question: MarkingQuestion;
  /** Mark damage with no voucher yet: ask what is unknown, then start. */
  begin: () => void;
  pickTerm: (family: RentalFamilyId) => void;
  pickClass: (vehicleClass: VehicleClass) => void;
  /** Try the last start again (after a failure). */
  retry: () => void;
}

/**
 * The first-tap flow: a rental job is asked Short- or Long-term, then — only
 * when the vehicle type cannot tell — Passenger or Commercial; then the
 * voucher is found or created and `onStarted` runs with it.
 */
export function useMarkingStart(
  facts: JobFacts,
  start: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>,
  onStarted: (voucher: JobVoucherRef) => void,
): MarkingStart {
  const [question, setQuestion] = useState<MarkingQuestion>(null);
  const [family, setFamily] = useState<RentalFamilyId>('exchange');
  const [lastType, setLastType] = useState<VoucherTypeId | null>(null);

  const startAs = (voucherType: VoucherTypeId) => {
    setQuestion(null);
    setLastType(voucherType);
    start(voucherType).then(onStarted, () => {
      // Not swallowed: the hook keeps the reason in `startError` (shown with
      // Try again) and logs anything unexpected.
    });
  };

  const proceed = (chosen: RentalFamilyId, asked?: VehicleClass) => {
    const voucherType = jobVoucherType(chosen, facts, asked, 'open'); // Task 7 picks the leg(s) from visitRentalLegs
    if (voucherType) return startAs(voucherType);
    setFamily(chosen);
    setQuestion('class');
  };

  return {
    question,
    begin: () => (jobFormKind(facts) === 'rental' ? setQuestion('term') : proceed('exchange')),
    pickTerm: (chosen) => proceed(chosen),
    pickClass: (vehicleClass) => proceed(family, vehicleClass),
    retry: () => {
      if (lastType) startAs(lastType);
    },
  };
}
