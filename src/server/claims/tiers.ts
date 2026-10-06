/**
 * Mobile sends majorJobClaim as a CSV of tier amounts ("12", "25", "40",
 * SRT-only "32"). Each amount maps to a fc_runner_rates key; a missing rate
 * row falls back to the sent amount so money is never silently dropped.
 */
export function sumTiers(
  raw: string | null,
  rates: Record<string, number>,
): { amount: number; label: string | null } {
  if (!raw) return { amount: 0, label: null };
  const amounts = raw
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (amounts.length === 0) return { amount: 0, label: null };

  const tierFor = (
    n: number,
  ): { key: string; slug: 'TIER_1' | 'TIER_2' | 'TIER_SRT' | 'TIER_3' } | null => {
    if (n >= 40) return { key: 'major_tier_3', slug: 'TIER_3' };
    // SRT-only tier ($32) on Recovery/Breakdown jobs — sits between tier 2
    // and 3. Missing rate row falls back to the sent amount below.
    if (n >= 32) return { key: 'major_tier_srt', slug: 'TIER_SRT' };
    if (n >= 25) return { key: 'major_tier_2', slug: 'TIER_2' };
    if (n >= 12) return { key: 'major_tier_1', slug: 'TIER_1' };
    return null;
  };

  let total = 0;
  const slugs: string[] = [];
  for (const n of amounts) {
    const t = tierFor(n);
    if (!t) continue;
    total += rates[t.key] ?? n;
    slugs.push(t.slug);
  }
  return {
    amount: Number(total.toFixed(2)),
    label: slugs.length > 0 ? slugs.join('+') : null,
  };
}
