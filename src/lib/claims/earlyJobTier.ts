// Early Job $25 on the report's tier CSV ("25", "32,25", …). One $25 per
// visit: a tier the automatic 5th-visit rule already pays is never doubled or
// removed (R8). Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md
import type { ClaimTier } from '@/lib/claimEligibility';
import { EARLY_JOB_TIER } from './earlyStart';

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
  if (pays) return governed.length ? joinOrNull(list) : joinOrNull([...list, EARLY_JOB_TIER]);
  const ruleToken = ruleAllowed ? ruleAllowed.slice('claim'.length) : null;
  if (ruleToken && governed.includes(ruleToken)) return joinOrNull(list);
  return joinOrNull(list.filter((t) => t !== EARLY_JOB_TIER));
}

/** The tier the report submit allows: the locked Early Job $25 while it pays, else the rule's. */
export function allowedTierWithEarlyJob(ruleAllowed: ClaimTier | null, pays: boolean): ClaimTier | null {
  return pays ? 'claim25' : ruleAllowed;
}
