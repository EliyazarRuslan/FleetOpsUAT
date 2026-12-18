/**
 * The rental-agreement part of the Open Rental handover (D5, D13): Delivered is
 * refused while the customer still has to sign. Placing, signed and unable never
 * block (unable is the escape hatch). Off when the flag or schema is off.
 * The rentals lane hands the car out with a check-out instead of Delivered:
 * `signingBlocksHandOut` holds that hand-out by plate.
 */
import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { canSignAgreement, type SigningJob } from '@/lib/agreementSigning/eligibility';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { CLOSED_JOB_STATUSES } from '@/server/preopen/closedJobStatuses';
import { normalizePlate } from '@/server/vehicleCondition/rows';
import { agreementSigningReady } from './schema';
import { getActiveForJob } from './store';

type Leg = { completed?: boolean; unsuccessful?: boolean; scope?: string | null; workshop?: string | null };

export const AGREEMENT_SIGN_REQUIRED = 'AGREEMENT_SIGN_REQUIRED';
export const SIGN_REQUIRED_MESSAGE = 'Customer must sign the rental agreement.';

/** The target is the caller's open visit from pairs. Only hold it when a signature can be collected. */
export async function signingBlocksDelivery(
  pool: sql.ConnectionPool, jobId: string, target: Leg, job: SigningJob, pairs: readonly Leg[],
): Promise<boolean> {
  if (!canSignAgreement(job, pairs, p => p === target)) return false;
  if (!(await agreementSigningReady(pool))) return false;
  return (await getActiveForJob(pool, jobId))?.status === 'awaiting';
}

interface AwaitingJobRow {
  status: string | null;
  job_type: string | null;
  job_scope: string | null;
  time_slot: string | null;
  workshop_scopes: string | null;
}

/** Upper bound on awaiting agreements read for one plate (there is normally one). */
const AWAITING_MAX = 20;
const CLOSED_SQL = CLOSED_JOB_STATUSES.map((s) => `'${s}'`).join(', ');

/**
 * True when a live job on `plate` has an agreement awaiting the customer's
 * signature. Keyed by plate, never by a job id the phone sends. Uses the same
 * open visit rule as mobile signing, so every job shape that can
 * carry an agreement (lane, time-slot Open Rental, Open-Close) is held.
 * `pool` should be the read pool: this only reads.
 */
export async function signingBlocksHandOut(pool: sql.ConnectionPool, plate: string): Promise<boolean> {
  const wanted = normalizePlate(normalizeVehiclePlate(plate));
  if (!wanted) return false;
  if (!(await agreementSigningReady(pool))) return false;
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), wanted)
    .input('awaiting', sql.NVarChar(20), 'awaiting')
    .query<AwaitingJobRow>(`
      SELECT TOP ${AWAITING_MAX} j.job_type, j.job_scope, j.time_slot, j.workshop_scopes, j.status
      FROM fc_job_agreement_signings s
      INNER JOIN fc_detailing_jobs j ON j.id = s.job_id
      WHERE s.status = @awaiting
        AND UPPER(REPLACE(REPLACE(j.vehicle_number, ' ', ''), '-', '')) = @plate
        AND (j.status IS NULL OR UPPER(j.status) NOT IN (${CLOSED_SQL}))`);
  return result.recordset.some((job) => canSignAgreement(
    { jobType: job.job_type, jobScope: job.job_scope, timeSlot: job.time_slot, status: job.status },
    normalizeWorkshopScopes(job.workshop_scopes),
  ));
}

export const signRequiredResponse = () => NextResponse.json(
  { success: false, error: SIGN_REQUIRED_MESSAGE, code: AGREEMENT_SIGN_REQUIRED },
  { status: 409 },
);
