import { describe, expect, it } from 'vitest';
import { sumTiers } from './tiers';

const RATES = { major_tier_1: 12, major_tier_2: 25, major_tier_srt: 32, major_tier_3: 40 };

describe('sumTiers', () => {
  it('returns zero for empty input', () => {
    expect(sumTiers(null, RATES)).toEqual({ amount: 0, label: null });
    expect(sumTiers('', RATES)).toEqual({ amount: 0, label: null });
  });
  it('maps a single tier to its rate and slug', () => {
    expect(sumTiers('25', RATES)).toEqual({ amount: 25, label: 'TIER_2' });
  });
  it('sums several tiers and joins the labels', () => {
    const r = sumTiers('12,25', RATES);
    expect(r.amount).toBe(37);
    expect(r.label).toMatch(/TIER_1/);
    expect(r.label).toMatch(/TIER_2/);
  });
  it('falls back to the sent amount when the rate row is missing', () => {
    expect(sumTiers('32', { major_tier_1: 12 }).amount).toBe(32);
  });
});
