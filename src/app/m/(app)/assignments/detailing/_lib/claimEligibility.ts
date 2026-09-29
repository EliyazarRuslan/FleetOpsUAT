import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { ClaimTier } from '@/lib/claimEligibility';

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
  form: Record<TierKey, boolean>;
  set: (key: ClaimTier, value: boolean) => void;
}

/**
 * Server eligibility for the caller's current visit on this job (not
 * persisted offline — offline the governed tiers stay locked). Also clears a
 * tier restored from a draft that the visit no longer qualifies for, so the
 * trip total never carries it; the page owns that state, so it happens here.
 */
export function useClaimEligibility({
  assignmentId, loading, locked, reviewMode, form, set,
}: UseClaimEligibilityArgs): ClaimEligibilityState {
  const active = !loading && !locked && !reviewMode && Boolean(assignmentId);
  const q = useQuery<EligibilityDto>({
    queryKey: ['mobile-claim-eligibility', assignmentId],
    queryFn: ({ signal }) =>
      mobileApi.get<EligibilityDto>(`/api/mobile/assignments/${encodeURIComponent(assignmentId)}/claim-eligibility`, signal),
    enabled: active,
    staleTime: 30_000,
  });
  const state = toState(q);
  const stale = active ? ineligibleSelectedTiers(form, state).join(',') : '';
  useEffect(() => {
    if (!stale) return;
    for (const key of stale.split(',') as ClaimTier[]) set(key, false);
    // `set` is the page's field setter, re-created each render; `stale` is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale]);
  return state;
}
