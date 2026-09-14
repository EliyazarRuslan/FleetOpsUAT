/**
 * Earnings Ledger — Recovery tier incentives (RECOVERY table only).
 *
 * Two flat, per-SRT, per-month amounts tiered by that SRT's own monthly count.
 * Fewer outsourced tows / replacements → higher tier. Rates from the "From 1
 * Jan 26" rate sheet. Kept in lib (no server imports) like rates.ts so pure
 * rules, server aggregators and the UI share one source. All money SGD.
 * Spec: docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md
 */

/** First payroll month (yyyy-mm) these tiers apply to; earlier months pay $0. */
export const TIER_EFFECTIVE_FROM = '2026-01';

/** One band: any count ≤ `upTo` (and above the previous band) pays `amount`. */
export interface TierBand {
  readonly upTo: number;
  readonly amount: number;
}

/** A. Outsource jobs (breakdown reports with a towing vendor). */
export const OUTSOURCE_TIERS: readonly TierBand[] = [
  { upTo: 30, amount: 8 },
  { upTo: 40, amount: 4 },
  { upTo: Infinity, amount: 2 },
];

/** B. Replacement vehicles issued (breakdown reports with replacement needed). */
export const REPLACEMENT_TIERS: readonly TierBand[] = [
  { upTo: 60, amount: 48 },
  { upTo: 65, amount: 42 },
  { upTo: 75, amount: 36 },
  { upTo: Infinity, amount: 32 },
];

/** Flat amount for a monthly count; 0 when nothing was counted. */
export function tierAmount(table: readonly TierBand[], count: number): number {
  const n = Number.isFinite(count) ? Math.max(Math.floor(count), 0) : 0;
  if (n === 0) return 0;
  return table.find((band) => n <= band.upTo)?.amount ?? 0;
}

const inForce = (month: string): boolean => month >= TIER_EFFECTIVE_FROM;

/** Outsource Jobs Tier for the month, or 0 before the effective month. */
export function outsourceTierAmount(count: number, month: string): number {
  return inForce(month) ? tierAmount(OUTSOURCE_TIERS, count) : 0;
}

/** Replacement Issued Tier for the month, or 0 before the effective month. */
export function replacementTierAmount(count: number, month: string): number {
  return inForce(month) ? tierAmount(REPLACEMENT_TIERS, count) : 0;
}

/** "≤ 30 → $8 · 31–40 → $4 · > 40 → $2" — for the "why this amount" rule sentence. */
export function describeTiers(table: readonly TierBand[]): string {
  return table
    .map((band, i) => {
      const prev = i === 0 ? 0 : table[i - 1].upTo;
      const range = band.upTo === Infinity ? `> ${prev}` : i === 0 ? `≤ ${band.upTo}` : `${prev + 1}–${band.upTo}`;
      return `${range} → $${band.amount}`;
    })
    .join(' · ');
}
