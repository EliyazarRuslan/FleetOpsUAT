'use client';

import { useEffect, useRef } from 'react';
import { isOfflineError, MobileApiError } from '@/lib/mobile/client';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import type { VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { jobFactsOf } from '../_components/condition/jobFacts';
import { preparedVoucherType } from './preparedVoucherType';
import type { JobVoucherState } from './useJobVoucher';

/**
 * Ahead of time: once the visit is started and the job has no voucher yet,
 * create it while there is signal, so marking and the voucher still open if
 * the CCR loses it later. Quiet — a failure leaves the first tap as before.
 * Once per job while mounted; an offline failure is tried again on the next
 * change (the job, its state or its card).
 */
export function usePrepareJobVoucher(
  card: DetailingCard | null,
  state: JobVoucherState,
  prepare: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>,
  vehicleOutcome: VehicleOutcomeCode | null = null,
): void {
  const jobId = card?.id ?? '';
  const aheadType = card && state.kind === 'none' ? preparedVoucherType(card, jobFactsOf(card, vehicleOutcome)) : null;
  // Per job AND form: a recovery switching to the Service Breakdown Form prepares that one too.
  const preparedFor = useRef('');
  useEffect(() => {
    const key = `${jobId}:${aheadType ?? ''}`;
    if (!aheadType || preparedFor.current === key) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    preparedFor.current = key;
    prepare(aheadType).catch((err: unknown) => {
      // A refused switch (the other form is signed) stays refused — the block says why; never re-ask.
      if (err instanceof MobileApiError && err.code === 'OTHER_FORM_SIGNED') return;
      preparedFor.current = '';
      if (!isOfflineError(err)) console.error(`[job-voucher] could not create the voucher ahead for job ${jobId}`, err);
    });
  }, [aheadType, jobId, prepare]);
}
