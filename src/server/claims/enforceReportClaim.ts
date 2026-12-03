// Server-side guard for the report's Additional Major Job Claim: the tier a
// CCR sent is checked against the visit's eligibility and kept, lowered or
// dropped (never raised); the trip total is then re-derived from the final
// tier (flat) or $2 × details, so an older phone that still adds the $2 on top
// of the tier is corrected too. The report itself is never rejected over a
// tier — an offline-queued report must still land (spec 2026-09-29).
import { enforceTier, TIER_AMOUNTS, type ClaimTier } from '@/lib/claimEligibility';
import { PER_DETAIL_ALLOWANCE, tripAllowanceTotal } from '@/lib/claims/tripAllowance';

const TIER_BY_AMOUNT: Record<string, ClaimTier> = { '12': 'claim12', '25': 'claim25', '40': 'claim40' };

export interface ReportClaimInput {
  /** CSV of tier amounts, e.g. "25" (legacy records may hold "12,25"). */
  majorJobClaim?: string;
  totalTripAllowance?: number;
  /** No. of Detail on the report (defaults to 1, like the form). */
  numberOfDetail?: number;
}

export interface ReportClaimResult extends ReportClaimInput {
  adjustment: { from: ClaimTier; to: ClaimTier | null } | null;
}

const splitTiers = (csv: string | undefined): string[] =>
  (csv ?? '').split(',').map((t) => t.trim()).filter(Boolean);

/** The report's trip total for its final tier CSV; untouched when the phone sent none. */
function tripTotalFor(input: ReportClaimInput, majorJobClaim: string | undefined): number | undefined {
  if (input.totalTripAllowance == null) return undefined;
  const tierAmount = splitTiers(majorJobClaim)
    .map((t) => parseInt(t, 10))
    .filter((n) => Number.isFinite(n) && n > 0)
    .reduce((sum, n) => sum + n, 0);
  return tripAllowanceTotal(input.numberOfDetail ?? 1, tierAmount, PER_DETAIL_ALLOWANCE);
}

export interface EnforceOptions {
  /** Same Trip follower: pays $0 — 0 details, no tier, $0 trip total. */
  sameTrip?: boolean;
}

export function enforceReportClaim(
  input: ReportClaimInput,
  allowed: ClaimTier | null,
  opts: EnforceOptions = {},
): ReportClaimResult {
  const tokens = splitTiers(input.majorJobClaim);
  const governed = tokens.flatMap((t) => (TIER_BY_AMOUNT[t] ? [TIER_BY_AMOUNT[t]] : []));
  if (opts.sameTrip) {
    const requested = governed.length
      ? governed.reduce((a, b) => (TIER_AMOUNTS[b] > TIER_AMOUNTS[a] ? b : a))
      : null;
    return {
      majorJobClaim: undefined,
      totalTripAllowance: 0,
      numberOfDetail: 0,
      adjustment: requested ? { from: requested, to: null } : null,
    };
  }
  const ungoverned = tokens.filter((t) => !TIER_BY_AMOUNT[t]); // $32 SRT tier
  const unchanged = (): ReportClaimResult => ({
    ...input, totalTripAllowance: tripTotalFor(input, input.majorJobClaim), adjustment: null,
  });
  if (governed.length === 0) return unchanged();

  const requested = governed.reduce((a, b) => (TIER_AMOUNTS[b] > TIER_AMOUNTS[a] ? b : a));
  const { tier, adjusted } = enforceTier(requested, allowed);
  if (!adjusted && governed.length === 1) return unchanged();

  const next = [...ungoverned, ...(tier ? [String(TIER_AMOUNTS[tier])] : [])];
  const majorJobClaim = next.length ? next.join(',') : undefined;
  return {
    majorJobClaim,
    totalTripAllowance: tripTotalFor(input, majorJobClaim),
    adjustment: { from: requested, to: tier },
  };
}
