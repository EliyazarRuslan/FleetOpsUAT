import { describe, expect, it } from 'vitest';
import { majorJobClaimCsv, sumTiers } from './majorJobClaim';

describe('sumTiers', () => {
  const rates = { major_tier_1: 12, major_tier_2: 25, major_tier_srt: 32, major_tier_3: 40 };

  it('maps a single $25 pick to tier 2', () => {
    expect(sumTiers('25', rates)).toEqual({ amount: 25, label: 'TIER_2' });
  });

  it('falls back to the sent amount when the rate row is missing', () => {
    expect(sumTiers('25', {})).toEqual({ amount: 25, label: 'TIER_2' });
  });

  it('sums a legacy multi-select CSV', () => {
    expect(sumTiers('12,25', rates)).toEqual({ amount: 37, label: 'TIER_1+TIER_2' });
  });

  it('returns nothing for a blank claim', () => {
    expect(sumTiers(null, rates)).toEqual({ amount: 0, label: null });
    expect(sumTiers('', rates)).toEqual({ amount: 0, label: null });
  });
});

describe('majorJobClaimCsv', () => {
  const none = { claim12: false, claim25: false, claim32: false, claim40: false };

  it('emits the selected tier', () => {
    expect(majorJobClaimCsv({ ...none, claim25: true })).toBe('25');
  });

  it('omits the field when no tier is selected', () => {
    expect(majorJobClaimCsv(none)).toBeUndefined();
  });
});
