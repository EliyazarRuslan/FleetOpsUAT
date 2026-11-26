'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { loadDetailingCard } from '@/app/m/(app)/assignments/detailing/_lib/loadDetailingCard';
import { jobFactsOf } from '@/app/m/(app)/assignments/detailing/_components/condition/jobFacts';
import type { JobFacts } from '@/lib/jobMarking/jobVoucher';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { returnStageLock, type ReturnStageLock } from './returnStageLock';

/**
 * The job behind a voucher, as the job page reads it — through the same
 * cached loader (active list → completed list → recovery job), so it also
 * answers offline. Null with no job or when the card is not found.
 */
function useJobFacts(jobId: string | null): JobFacts | null {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['voucher-job-facts', jobId],
    queryFn: async () => {
      const { card } = await loadDetailingCard(queryClient, jobId ?? '');
      return card ? jobFactsOf(card) : null;
    },
    enabled: Boolean(jobId),
    staleTime: 30_000,
  });
  return data ?? null;
}

export interface EditorReturnLock extends ReturnStageLock {
  /** Signed legs plus the closed stages: what an automatic fill must not write to. */
  fillLocks: ReadonlySet<string>;
  /** The section card's closed line, or undefined when the section is open. */
  lineFor: (sectionKey: string) => string | undefined;
}

/**
 * The voucher's return sections that stay closed until the job reaches its
 * return moment — only while the voucher is a draft tied to a job.
 */
export function useReturnStageLock(
  form: Pick<VehicleVoucherForm, 'status' | 'jobId'> | undefined,
  template: VoucherTemplate | null,
  signedLegs: ReadonlySet<string>,
): EditorReturnLock {
  const jobId = form?.status === 'DRAFT' ? form.jobId : null;
  const lock = returnStageLock(template, useJobFacts(jobId ?? null), signedLegs);
  return {
    ...lock,
    fillLocks: lock.closed.size > 0 ? new Set([...signedLegs, ...lock.closed]) : signedLegs,
    lineFor: (sectionKey) => (lock.closed.has(sectionKey) ? lock.line : undefined),
  };
}
