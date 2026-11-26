'use client';

import { useEffect, useRef } from 'react';
import { isOfflineError } from '@/lib/mobile/client';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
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
): void {
  const jobId = card?.id ?? '';
  const aheadType = card && state.kind === 'none' ? preparedVoucherType(card, jobFactsOf(card)) : null;
  const preparedFor = useRef('');
  useEffect(() => {
    if (!aheadType || preparedFor.current === jobId) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    preparedFor.current = jobId;
    prepare(aheadType).catch((err: unknown) => {
      preparedFor.current = '';
      if (!isOfflineError(err)) console.error(`[job-voucher] could not create the voucher ahead for job ${jobId}`, err);
    });
  }, [aheadType, jobId, prepare]);
}
