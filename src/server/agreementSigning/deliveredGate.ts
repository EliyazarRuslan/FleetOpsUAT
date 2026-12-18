/**
 * The rental-agreement part of the Open Rental handover (D5, D13): Delivered is
 * refused while the customer still has to sign. Placing, signed and unable never
 * block (unable is the escape hatch). Off when the flag or schema is off.
 * The rentals lane hands the car out with a check-out instead of Delivered:
 * `signingBlocksHandOut` holds that hand-out by plate.
 */
import { NextResponse } from 'next/server';
import type { sql } from '@/lib/db';
import { isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { liveRentalJobIdsOnPlate } from '@/server/preopen/handoverJob';
import { agreementSigningReady } from './schema';
import { getActiveForJob } from './store';

type Leg = { scope?: string | null; workshop?: string | null };

export const AGREEMENT_SIGN_REQUIRED = 'AGREEMENT_SIGN_REQUIRED';
export const SIGN_REQUIRED_MESSAGE = 'Customer must sign the rental agreement.';

/** True when `target` (the caller's open leg) is a handover leg and the job's agreement awaits a signature. */
export async function signingBlocksDelivery(pool: sql.ConnectionPool, jobId: string, target: Leg): Promise<boolean> {
  if (!isOpenRentalScopePair(target) && !isOpenCloseRentalScopePair(target)) return false;
  if (!(await agreementSigningReady(pool))) return false;
  return (await getActiveForJob(pool, jobId))?.status === 'awaiting';
}

/**
 * True when a live rental job on `plate` has an agreement awaiting the customer's
 * signature. Keyed by plate, never by a job id the phone sends.
 */
export async function signingBlocksHandOut(pool: sql.ConnectionPool, plate: string): Promise<boolean> {
  if (!(await agreementSigningReady(pool))) return false;
  for (const jobId of await liveRentalJobIdsOnPlate(plate)) {
    if ((await getActiveForJob(pool, jobId))?.status === 'awaiting') return true;
  }
  return false;
}

export const signRequiredResponse = () => NextResponse.json(
  { success: false, error: SIGN_REQUIRED_MESSAGE, code: AGREEMENT_SIGN_REQUIRED },
  { status: 409 },
);
