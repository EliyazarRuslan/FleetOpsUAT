import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { ClaimTier } from '@/lib/claimEligibility';
import { deriveTripAllowance } from '../_components/tripAllowance';

/** $12/$25/$40 are governed by the visit rules; $32 (SRT) is not. */
const GOVERNED = ['claim12', 'claim25', 'claim40'] as const;
type TierKey = ClaimTier | 'claim32';

interface EligibilityDto {
  allowedTier: ClaimTier | null;
  ordinal: number;
  startedAt: string | null;
  reason: string | null;
}

export interface ClaimEligibilityState {
  status: 'loading' | 'offline' | 'error' | 'ready';
  allowedTier: ClaimTier | null;
  reason: string | null;
  ordinal: number | null;
}

const isGoverned = (key: TierKey): key is ClaimTier => (GOVERNED as readonly string[]).includes(key);

/** Whether a tier radio may be picked, given what the server said. */
export function tierAvailability(key: TierKey, e: ClaimEligibilityState): { enabled: boolean } {
  if (!isGoverned(key)) return { enabled: true };
  return { enabled: e.status === 'ready' && e.allowedTier === key };
}

/** Governed tiers selected (e.g. restored from a draft) that the visit no longer allows. */
export function ineligibleSelectedTiers(
  form: Record<TierKey, boolean>,
  e: ClaimEligibilityState,
): ClaimTier[] {
  if (e.status !== 'ready') return [];
  return GOVERNED.filter((k) => form[k] && e.allowedTier !== k);
}

/** The tier flags + inputs the trip total is derived from. */
export interface ClaimFields {
  claim12: boolean;
  claim25: boolean;
  claim32: boolean;
  claim40: boolean;
  numberOfDetail: string;
}

/**
 * The claim as it will be filed: a governed tier the visit no longer
 * qualifies for (e.g. restored from a draft) is dropped once the server has
 * answered, and the trip total is re-derived to match. Before an answer the
 * form is taken as-is (the server re-checks on submit anyway).
 */
export function effectiveClaims<T extends ClaimFields>(form: T, e: ClaimEligibilityState): T & { totalTripAllowance: string } {
  const stale = ineligibleSelectedTiers(form, e);
  const next = stale.reduce((acc, k) => ({ ...acc, [k]: false }), form);
  return { ...next, totalTripAllowance: deriveTripAllowance(next) };
}

/** Report payload for the Additional Major Job Claim and the trip total. */
export function claimPayload(
  form: ClaimFields,
  e: ClaimEligibilityState,
): { majorJobClaim?: string; totalTripAllowance?: number } {
  const f = effectiveClaims(form, e);
  const parts = (['claim12', 'claim25', 'claim32', 'claim40'] as const)
    .filter((k) => f[k])
    .map((k) => k.slice('claim'.length));
  const total = parseInt(f.totalTripAllowance, 10);
  return {
    majorJobClaim: parts.length > 0 ? parts.join(',') : undefined,
    totalTripAllowance: Number.isFinite(total) ? total : undefined,
  };
}

/** One line under the tiers explaining the current state. */
export function eligibilityHint(e: ClaimEligibilityState): string {
  switch (e.status) {
    case 'loading':
      return 'Checking which claim applies…';
    case 'offline':
      return 'Claim tiers need a connection to check eligibility.';
    case 'error':
      return 'Could not check claim eligibility — try again shortly.';
    default:
      return e.allowedTier
        ? `Visit ${e.ordinal} of the day — this visit qualifies. Tap it again to clear.`
        : e.reason ?? 'No major job claim applies to this visit.';
  }
}

function toState(q: {
  data?: EligibilityDto;
  isError: boolean;
  fetchStatus: string;
}): ClaimEligibilityState {
  if (q.data) return { status: 'ready', allowedTier: q.data.allowedTier, reason: q.data.reason, ordinal: q.data.ordinal };
  if (q.isError) return { status: 'error', allowedTier: null, reason: null, ordinal: null };
  if (q.fetchStatus === 'paused') return { status: 'offline', allowedTier: null, reason: null, ordinal: null };
  return { status: 'loading', allowedTier: null, reason: null, ordinal: null };
}

interface UseClaimEligibilityArgs {
  assignmentId: string;
  /** The form is still prefilling from the job card. */
  loading: boolean;
  /** Read-only form (finished job / not this CCR's) — nothing to check. */
  locked: boolean;
  reviewMode: boolean;
}

/** Server eligibility for the caller's current visit on this job. Not
 *  persisted offline — offline the governed tiers stay locked. */
export function useClaimEligibility({
  assignmentId, loading, locked, reviewMode,
}: UseClaimEligibilityArgs): ClaimEligibilityState {
  const active = !loading && !locked && !reviewMode && Boolean(assignmentId);
  const q = useQuery<EligibilityDto>({
    queryKey: ['mobile-claim-eligibility', assignmentId],
    queryFn: ({ signal }) =>
      mobileApi.get<EligibilityDto>(`/api/mobile/assignments/${encodeURIComponent(assignmentId)}/claim-eligibility`, signal),
    enabled: active,
    staleTime: 30_000,
  });
  return toState(q);
}
