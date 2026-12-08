/**
 * A job that only brings a vehicle back: every visit on it is the
 * "Returning of Vehicle" leg (e.g. the car already sits at the workshop and
 * the CCR takes it back). Nothing is collected on such a job, so its exchange
 * form has only the return-moment stages — on the phone, in the Submit
 * signature check and on the voucher PDF. Pure, client-safe.
 */
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

export interface ReturnOnlyInput {
  /** fc_detailing_jobs.job_scope. */
  jobScope: string | null | undefined;
  /** The job's workshop & job scope pairs (visits). */
  visits: readonly { scope?: string | null; unsuccessful?: boolean }[];
}

/**
 * Every visit that was not a failed trip is "Returning of Vehicle"; with no
 * such visit (a legacy job, or only failed trips) the job's own scope decides.
 */
export function isReturnOnlyJob({ jobScope, visits }: ReturnOnlyInput): boolean {
  const live = visits.filter((v) => !v.unsuccessful);
  if (live.length === 0) return isReturnVehicleScope(jobScope);
  return live.every((v) => isReturnVehicleScope(v.scope));
}
