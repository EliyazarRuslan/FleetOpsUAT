import { jobFormKind, jobVoucherType, type JobFacts } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VoucherTypeId } from '@/lib/vehicleVouchers/types';

/**
 * The voucher to create ahead of time for this job, so it is already on the
 * phone if the CCR later loses signal — or null when it must wait for the
 * first tap. Only once the caller's visit is started (a job merely opened
 * never uses a voucher number), and only when nothing has to be asked: a
 * rental job is asked Short- or Long-term, and a vehicle whose type cannot
 * tell is asked Passenger or Commercial.
 */
export function preparedVoucherType(card: DetailingCard, facts: JobFacts): VoucherTypeId | null {
  if (card.visitStarted !== true) return null;
  // The Service Breakdown Form is never made ahead: switching forms waits for
  // the SRT's own tap on Start the form (a radio tap alone switches nothing).
  if (jobFormKind(facts) !== 'exchange') return null;
  return jobVoucherType('exchange', facts);
}
