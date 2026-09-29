// Server-side guard for the report's Additional Major Job Claim: the tier a
// CCR sent is checked against the visit's eligibility and kept, lowered or
// dropped (never raised); the trip total the client derived is corrected by
// the same amount. The report itself is never rejected over a tier — an
// offline-queued report must still land (spec 2026-09-29).
import { enforceTier, TIER_AMOUNTS, type ClaimTier } from '@/lib/claimEligibility';

const TIER_BY_AMOUNT: Record<string, ClaimTier> = { '12': 'claim12', '25': 'claim25', '40': 'claim40' };

export interface ReportClaimInput {
  /** CSV of tier amounts, e.g. "25" (legacy records may hold "12,25"). */
  majorJobClaim?: string;
  totalTripAllowance?: number;
}

export interface ReportClaimResult extends ReportClaimInput {
  adjustment: { from: ClaimTier; to: ClaimTier | null } | null;
}

export function enforceReportClaim(input: ReportClaimInput, allowed: ClaimTier | null): ReportClaimResult {
  const tokens = (input.majorJobClaim ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const governed = tokens.flatMap((t) => (TIER_BY_AMOUNT[t] ? [TIER_BY_AMOUNT[t]] : []));
  const ungoverned = tokens.filter((t) => !TIER_BY_AMOUNT[t]); // $32 SRT tier
  if (governed.length === 0) return { ...input, adjustment: null };

  const requested = governed.reduce((a, b) => (TIER_AMOUNTS[b] > TIER_AMOUNTS[a] ? b : a));
  const { tier, adjusted } = enforceTier(requested, allowed);
  if (!adjusted && governed.length === 1) return { ...input, adjustment: null };

  const next = [...ungoverned, ...(tier ? [String(TIER_AMOUNTS[tier])] : [])];
  const removed = governed.reduce((sum, t) => sum + TIER_AMOUNTS[t], 0) - (tier ? TIER_AMOUNTS[tier] : 0);
  return {
    majorJobClaim: next.length ? next.join(',') : undefined,
    totalTripAllowance: input.totalTripAllowance == null ? undefined : Math.max(0, input.totalTripAllowance - removed),
    adjustment: { from: requested, to: tier },
  };
}
