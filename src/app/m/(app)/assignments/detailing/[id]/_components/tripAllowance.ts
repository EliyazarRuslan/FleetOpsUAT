/** Base trip allowance in SGD per detail (mirrors fc_runner_rates per_detail). */
export const PER_DETAIL_ALLOWANCE = 2;

export const MAJOR_CLAIM_AMOUNTS = { claim12: 12, claim25: 25, claim32: 32, claim40: 40 } as const;

interface TripAllowanceInputs {
  claim12: boolean;
  claim25: boolean;
  claim32: boolean;
  claim40: boolean;
  numberOfDetail: string;
}

/**
 * Total Trip Allowance business rule (2026-07-30): defaults to $2 per detail;
 * an Additional Major Job Claim REPLACES that default with the tier amount.
 * The field is derived and read-only in the UI, and the server records the
 * sent total verbatim (see insertMobileClaim).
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
  if (majorTotal > 0) return String(majorTotal);
  const details = parseInt(form.numberOfDetail, 10);
  return String((Number.isFinite(details) && details > 0 ? details : 1) * PER_DETAIL_ALLOWANCE);
}
