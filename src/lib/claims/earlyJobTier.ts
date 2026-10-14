// Early Job $25 on the report's tier CSV ("25", "32,25", …). One $25 per
// visit: a tier the automatic 5th-visit rule already pays is never doubled or
// removed (R8). Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md
import { TIER_AMOUNTS, type ClaimTier } from '@/lib/claimEligibility';
import { EARLY_JOB_AMOUNT, EARLY_JOB_TIER } from './earlyStart';

const GOVERNED = new Set(['12', '25', '40']);

const tokens = (csv: string | null | undefined): string[] =>
  (csv ?? '').split(',').map((t) => t.trim()).filter(Boolean);

const joinOrNull = (list: readonly string[]): string | null => (list.length ? list.join(',') : null);

/** The report tier CSV after the Early Job $25 starts (pays) or stops paying. */
export function tierAfterEarlyChange(
  csv: string | null | undefined,
  pays: boolean,
  ruleAllowed: ClaimTier | null,
): string | null {
  const list = tokens(csv);
  const governed = list.filter((t) => GOVERNED.has(t));
  if (pays) {
    if (governed.some((t) => t !== '12')) return joinOrNull(list);
    return joinOrNull([...list.filter((t) => t !== '12'), EARLY_JOB_TIER]);
  }
  const ruleToken = ruleAllowed ? ruleAllowed.slice('claim'.length) : null;
  if (ruleToken && governed.includes(ruleToken)) return joinOrNull(list);
  // The $25 goes; whatever the rule still owes this visit takes its place.
  const rest = list.filter((t) => t !== EARLY_JOB_TIER);
  return joinOrNull(ruleToken ? [...rest, ruleToken] : rest);
}

/**
 * The tier the report submit allows. While the Early Job pays the $25 is
 * allowed unless the rule already pays a tier of $25 or more (higher amount
 * wins, same as tierAfterEarlyChange).
 */
export function allowedTierWithEarlyJob(ruleAllowed: ClaimTier | null, pays: boolean): ClaimTier | null {
  if (!pays) return ruleAllowed;
  return ruleAllowed && TIER_AMOUNTS[ruleAllowed] >= EARLY_JOB_AMOUNT ? ruleAllowed : 'claim25';
}
