// Runner-link (/r/[token]) claim form: same Additional Major Job Claim rules
// as the mobile report (spec 2026-09-29). The claimant is the FleetOps login
// when signed in, else the token's runner name; unidentifiable → no tier.
import type { sql } from '@/lib/db';
import { enforceTier, type ClaimTier } from '@/lib/claimEligibility';
import { recordJobAction } from '@/server/detailing/jobActions';
import { resolveVisitEligibility } from './visitEligibility';

type Pool = { request: () => sql.Request };
export type RunnerTier = 'TIER_1' | 'TIER_2' | 'TIER_3';

const TO_CLAIM: Record<RunnerTier, ClaimTier> = { TIER_1: 'claim12', TIER_2: 'claim25', TIER_3: 'claim40' };
const TO_RUNNER: Record<ClaimTier, RunnerTier> = { claim12: 'TIER_1', claim25: 'TIER_2', claim40: 'TIER_3' };
const LABEL: Record<ClaimTier, string> = { claim12: '$12', claim25: '$25', claim40: '$40' };

export async function enforceRunnerTier(
  pool: Pool,
  args: { jobId: string; requested: RunnerTier | null; ccrEmail: string | null; runnerName: string | null },
): Promise<RunnerTier | null> {
  if (!args.requested) return null;
  const email = args.ccrEmail?.trim() ?? '';
  const name = args.runnerName?.trim() || null;
  const eligibility = email || name
    ? await resolveVisitEligibility(pool, args.jobId, { email, name })
    : null;
  const requested = TO_CLAIM[args.requested];
  const { tier, adjusted } = enforceTier(requested, eligibility?.allowed ?? null);
  if (adjusted) {
    recordJobAction({
      jobId: args.jobId,
      action: 'CLAIM_TIER_ADJUSTED',
      reason: tier
        ? `Major job claim ${LABEL[requested]} lowered to ${LABEL[tier]}`
        : `Major job claim ${LABEL[requested]} removed`,
      detail: eligibility?.reason ?? 'Runner link claimant could not be identified',
      actorEmail: email || null,
      actorName: name || email || null,
    }).catch((err) => console.error('[runner claim] tier adjustment history failed:', err));
  }
  return tier ? TO_RUNNER[tier] : null;
}
