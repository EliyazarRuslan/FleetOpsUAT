import { PER_DETAIL_ALLOWANCE, tripAllowanceTotal } from '@/lib/claims/tripAllowance';

export { PER_DETAIL_ALLOWANCE };

export const MAJOR_CLAIM_AMOUNTS = { claim12: 12, claim25: 25, claim32: 32, claim40: 40 } as const;

interface TripAllowanceInputs {
  claim12: boolean;
  claim25: boolean;
  claim32: boolean;
  claim40: boolean;
  numberOfDetail: string;
}

/**
 * Total Trip Allowance business rule (2026-10-19): $2 per detail, OR the
 * selected Additional Major Job Claim tier paid flat — a tier replaces the
 * per-detail base (2026-08-18 to 2026-10-19 it was added on top). The field
 * is derived and read-only in the UI; the server re-derives it on submit.
 *
 * The form allows only ONE tier (2026-07-31), but the sum is kept here so a
 * legacy record that stored two still totals correctly instead of silently
 * dropping one.
 */
export function deriveTripAllowance(form: TripAllowanceInputs): string {
  const majorTotal =
    (form.claim12 ? MAJOR_CLAIM_AMOUNTS.claim12 : 0) +
    (form.claim25 ? MAJOR_CLAIM_AMOUNTS.claim25 : 0) +
    (form.claim32 ? MAJOR_CLAIM_AMOUNTS.claim32 : 0) +
    (form.claim40 ? MAJOR_CLAIM_AMOUNTS.claim40 : 0);
  const details = parseInt(form.numberOfDetail, 10);
  return String(tripAllowanceTotal(Number.isFinite(details) && details > 0 ? details : 1, majorTotal, PER_DETAIL_ALLOWANCE));
}
