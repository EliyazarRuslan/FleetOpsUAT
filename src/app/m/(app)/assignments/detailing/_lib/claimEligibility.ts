import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import { TIER_AMOUNTS, type ClaimTier } from '@/lib/claimEligibility';
import { earlyJobLocksTier, type EarlyJobView } from '@/lib/claims/earlyStart';
import { deriveTripAllowance } from '../_components/tripAllowance';

/** $12/$25/$40 are governed by the visit rules; $32 (SRT) is not. */
const GOVERNED = ['claim12', 'claim25', 'claim40'] as const;
type TierKey = ClaimTier | 'claim32';

interface EligibilityDto {
  allowedTier: ClaimTier | null;
  ordinal: number;
  startedAt: string | null;
  reason: string | null;
  earlyJob?: EarlyJobView | null;
}

export interface ClaimEligibilityState {
  status: 'loading' | 'offline' | 'error' | 'ready';
  allowedTier: ClaimTier | null;
  reason: string | null;
  ordinal: number | null;
  /** Early Job $25 on this visit — from the server, else the cached job card. */
  earlyJob?: EarlyJobView | null;
}

const isGoverned = (key: TierKey): key is ClaimTier => (GOVERNED as readonly string[]).includes(key);

/** The server allows a rule tier worth more than the Early Job $25 — the higher amount wins (R8). */
function ruleOutranksEarlyJob(e: ClaimEligibilityState): boolean {
  if (e.status !== 'ready' || !e.allowedTier || !e.earlyJob) return false;
  return TIER_AMOUNTS[e.allowedTier] > e.earlyJob.amount;
}

/** The office set an Early Job on this visit: the $25 is ticked and not
 *  editable (D7) — unless the visit already earns a higher tier. */
export function earlyJobLock(e: ClaimEligibilityState): boolean {
  return Boolean(e.earlyJob && earlyJobLocksTier(e.earlyJob.state)) && !ruleOutranksEarlyJob(e);
}

/** One line under the tiers while an Early Job applies; null otherwise. */
export function earlyJobHint(view: EarlyJobView | null | undefined): string | null {
  if (!view) return null;
  if (view.state === 'SCHEDULED') return `Depart before ${view.cutoff} to keep the $${view.amount}.`;
  if (view.state === 'ON_TIME' || view.state === 'RESTORED') return `Early Job $${view.amount} kept.`;
  return null;
}

/** Whether a tier radio may be picked, given what the server said. */
export function tierAvailability(key: TierKey, e: ClaimEligibilityState): { enabled: boolean } {
  if (!isGoverned(key)) return { enabled: true };
  if (earlyJobLock(e)) return { enabled: false };
  return { enabled: e.status === 'ready' && e.allowedTier === key };
}

/** Governed tiers selected (e.g. restored from a draft) that the visit no longer allows. */
export function ineligibleSelectedTiers(
  form: Record<TierKey, boolean>,
  e: ClaimEligibilityState,
): ClaimTier[] {
  if (e.status !== 'ready' || earlyJobLock(e)) return [];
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
 * The claim as it will be filed. An Early Job lock files exactly the $25
 * (any other governed tier cleared). Otherwise a governed tier the visit no
 * longer qualifies for (e.g. restored from a draft) is dropped once the
 * server has answered, and the trip total is re-derived to match. Before an
 * answer the form is taken as-is (the server re-checks on submit anyway).
 */
export function effectiveClaims<T extends ClaimFields>(form: T, e: ClaimEligibilityState): T & { totalTripAllowance: string } {
  if (earlyJobLock(e)) {
    const locked = { ...form, claim12: false, claim25: true, claim40: false };
    return { ...locked, totalTripAllowance: deriveTripAllowance(locked) };
  }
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

function toState(
  q: { data?: EligibilityDto; isError: boolean; fetchStatus: string },
  fallback: EarlyJobView | null,
): ClaimEligibilityState {
  const earlyJob = q.data ? (q.data.earlyJob ?? null) : fallback;
  if (q.data) return { status: 'ready', allowedTier: q.data.allowedTier, reason: q.data.reason, ordinal: q.data.ordinal, earlyJob };
  if (q.isError) return { status: 'error', allowedTier: null, reason: null, ordinal: null, earlyJob };
  if (q.fetchStatus === 'paused') return { status: 'offline', allowedTier: null, reason: null, ordinal: null, earlyJob };
  return { status: 'loading', allowedTier: null, reason: null, ordinal: null, earlyJob };
}

/** Mobile has no socket: an Early Job form re-reads its state this often (Traffic changes). */
const EARLY_JOB_REFRESH_MS = 60_000;

/** Tagged for this visit (any state but UNTAGGED) — worth watching for Traffic changes. */
const isEarlyJob = (v: EarlyJobView | null | undefined): boolean => Boolean(v && v.state !== 'UNTAGGED');

interface UseClaimEligibilityArgs {
  assignmentId: string;
  /** The form is still prefilling from the job card. */
  loading: boolean;
  /** Read-only form (finished job / not this CCR's / not started) — nothing to check. */
  locked: boolean;
  reviewMode: boolean;
  /** The visit is not started yet: ask the server even on the read-only form,
   *  so a stale card (pre-feature, Traffic re-tag, feed attach failure) never
   *  hides an Early Job. */
  unstarted?: boolean;
  /** The cached job card's Early Job view: shown until the server answers,
   *  and keeps the query live on a not-yet-started form (Traffic changes). */
  fallbackEarlyJob?: EarlyJobView | null;
}

/** Server eligibility (and Early Job view) for the caller's current visit.
 *  Not persisted offline — offline the governed tiers stay locked, except an
 *  Early Job lock taken from the cached card. While the visit has an Early
 *  Job it refetches on focus and every 60 s. */
export function useClaimEligibility({
  assignmentId, loading, locked, reviewMode, unstarted = false, fallbackEarlyJob = null,
}: UseClaimEligibilityArgs): ClaimEligibilityState {
  const wanted = !locked || unstarted || isEarlyJob(fallbackEarlyJob);
  const active = !loading && !reviewMode && Boolean(assignmentId) && wanted;
  const q = useQuery<EligibilityDto>({
    queryKey: ['mobile-claim-eligibility', assignmentId],
    queryFn: ({ signal }) =>
      mobileApi.get<EligibilityDto>(`/api/mobile/assignments/${encodeURIComponent(assignmentId)}/claim-eligibility`, signal),
    enabled: active,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    // The latest known view decides: polling stops once Traffic untags it.
    refetchInterval: (query) =>
      active && isEarlyJob(query.state.data ? query.state.data.earlyJob : fallbackEarlyJob) ? EARLY_JOB_REFRESH_MS : false,
  });
  return toState(q, fallbackEarlyJob);
}
