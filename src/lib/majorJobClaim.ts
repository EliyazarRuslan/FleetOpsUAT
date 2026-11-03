/**
 * Additional Major Job Claim tiers filed from the mobile form.
 * The form sends a CSV of dollar amounts ("25", or legacy "12,25").
 * Rates in fc_runner_rates override those amounts when present.
 */

export interface MajorTierSum {
  amount: number;
  /** Audit label, e.g. "TIER_2". Null when nothing was selected. */
  label: string | null;
}

const tierFor = (
  n: number,
): { key: string; slug: 'TIER_1' | 'TIER_2' | 'TIER_SRT' | 'TIER_3' } | null => {
  if (n >= 40) return { key: 'major_tier_3', slug: 'TIER_3' };
  if (n >= 32) return { key: 'major_tier_srt', slug: 'TIER_SRT' };
  if (n >= 25) return { key: 'major_tier_2', slug: 'TIER_2' };
  if (n >= 12) return { key: 'major_tier_1', slug: 'TIER_1' };
  return null;
};

/** Sum every tier in a "12,25" CSV. Unknown fragments are skipped. */
export function sumTiers(
  raw: string | null | undefined,
  rates: Record<string, number>,
): MajorTierSum {
  if (!raw) return { amount: 0, label: null };
  const amounts = raw
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (amounts.length === 0) return { amount: 0, label: null };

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

/** CSV the detailing form posts. One tier in normal use. */
export function majorJobClaimCsv(flags: {
  claim12: boolean;
  claim25: boolean;
  claim32: boolean;
  claim40: boolean;
}): string | undefined {
  const parts: string[] = [];
  if (flags.claim12) parts.push('12');
  if (flags.claim25) parts.push('25');
  if (flags.claim32) parts.push('32');
  if (flags.claim40) parts.push('40');
  return parts.length > 0 ? parts.join(',') : undefined;
}
