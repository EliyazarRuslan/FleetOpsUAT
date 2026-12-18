/**
 * Which jobs may ask the customer to sign the rental agreement. Shared by the
 * upload route (authoritative) and the dashboard (to offer the tickbox).
 */
import { CLOSED_JOB_STATUSES } from '@/lib/closedJobStatuses';
import {
  isCloseRentalScopePair, isOpenCloseRentalScopePair, isOpenRentalDetailingJob, isOpenRentalScopePair,
} from '@/lib/openRental';

type ScopeLabel = { scope?: string | null; workshop?: string | null };
type JobLabel = { jobType?: string | null; jobScope?: string | null; timeSlot?: string | null };

/** The Open Rental and Open-Close handover legs of a job. */
export function signingLegs<P extends ScopeLabel>(pairs: readonly P[]): P[] {
  return pairs.filter(p => isOpenCloseRentalScopePair(p) || isOpenRentalScopePair(p));
}

export function isSigningEligibleJob(job: JobLabel, pairs: readonly ScopeLabel[]): boolean {
  const label = { scope: job.jobScope, workshop: job.jobType };
  if (signingLegs(pairs).length > 0 || isOpenCloseRentalScopePair(label) || isOpenRentalScopePair(label)) return true;
  // The shared planner helper also covers collection-only jobs for replacement sync.
  const collectionOnly = job.timeSlot?.trim().toUpperCase() === 'CLOSE_RENTAL'
    || isCloseRentalScopePair(label) || pairs.some(isCloseRentalScopePair);
  return !collectionOnly && isOpenRentalDetailingJob(job);
}

export type SigningJob = JobLabel & { status?: string | null };
type Visit = ScopeLabel & { completed?: boolean; unsuccessful?: boolean };

/** A closed job never signs. Explicit handover legs govern; otherwise an
 * eligible job is open for anyone already authorised to access the job. */
export function canSignAgreement<P extends Visit>(
  job: SigningJob, pairs: readonly P[], accepts: (pair: P) => boolean = () => true,
): boolean {
  const status = job.status?.trim().toUpperCase();
  if (CLOSED_JOB_STATUSES.some(s => s === status)) return false;
  const legs = signingLegs(pairs);
  if (legs.length) return legs.some(p => !p.completed && !p.unsuccessful && accepts(p));
  return isSigningEligibleJob(job, pairs);
}
