import { describe, expect, it } from 'vitest';
import {
  OUTSOURCE_TIERS,
  REPLACEMENT_TIERS,
  TIER_EFFECTIVE_FROM,
  describeTiers,
  outsourceTierAmount,
  replacementTierAmount,
  tierAmount,
} from './tiers';

const M = '2026-09';

describe('outsourceTierAmount (flat per month, per SRT)', () => {
  it('pays nothing for zero outsource jobs', () => {
    expect(outsourceTierAmount(0, M)).toBe(0);
  });
  it('Tier 3: 1–30 jobs → $8', () => {
    expect(outsourceTierAmount(1, M)).toBe(8);
    expect(outsourceTierAmount(20, M)).toBe(8);
    expect(outsourceTierAmount(30, M)).toBe(8);
  });
  it('Tier 2: 31–40 jobs → $4', () => {
    expect(outsourceTierAmount(31, M)).toBe(4);
    expect(outsourceTierAmount(40, M)).toBe(4);
  });
  it('Tier 1: more than 40 jobs → $2', () => {
    expect(outsourceTierAmount(41, M)).toBe(2);
    expect(outsourceTierAmount(45, M)).toBe(2);
    expect(outsourceTierAmount(400, M)).toBe(2);
  });
});

describe('replacementTierAmount (flat per month, per SRT)', () => {
  it('pays nothing for zero replacements', () => {
    expect(replacementTierAmount(0, M)).toBe(0);
  });
  it('Tier 4: 1–60 units → $48', () => {
    expect(replacementTierAmount(1, M)).toBe(48);
    expect(replacementTierAmount(60, M)).toBe(48);
  });
  it('Tier 3: 61–65 units → $42', () => {
    expect(replacementTierAmount(61, M)).toBe(42);
    expect(replacementTierAmount(65, M)).toBe(42);
  });
  it('Tier 2: 66–75 units → $36', () => {
    expect(replacementTierAmount(66, M)).toBe(36);
    expect(replacementTierAmount(75, M)).toBe(36);
  });
  it('Tier 1: more than 75 units → $32', () => {
    expect(replacementTierAmount(76, M)).toBe(32);
    expect(replacementTierAmount(200, M)).toBe(32);
  });
});

describe('effective date', () => {
  it('starts at 2026-01', () => {
    expect(TIER_EFFECTIVE_FROM).toBe('2026-01');
  });
  it('months before 2026-01 pay $0 regardless of count', () => {
    expect(outsourceTierAmount(10, '2025-12')).toBe(0);
    expect(replacementTierAmount(10, '2025-12')).toBe(0);
  });
  it('2026-01 itself pays', () => {
    expect(outsourceTierAmount(10, '2026-01')).toBe(8);
    expect(replacementTierAmount(10, '2026-01')).toBe(48);
  });
});

describe('tierAmount', () => {
  it('ignores negative or non-integer counts by flooring to zero', () => {
    expect(tierAmount(OUTSOURCE_TIERS, -3)).toBe(0);
    expect(tierAmount(REPLACEMENT_TIERS, Number.NaN)).toBe(0);
  });
  it('tables are ordered by ascending upper bound with an open last tier', () => {
    for (const table of [OUTSOURCE_TIERS, REPLACEMENT_TIERS]) {
      const bounds = table.map((t) => t.upTo);
      expect(bounds.at(-1)).toBe(Infinity);
      expect([...bounds].sort((a, b) => a - b)).toEqual(bounds);
    }
  });
});

describe('describeTiers', () => {
  it('renders the outsource bands', () => {
    expect(describeTiers(OUTSOURCE_TIERS)).toBe('≤ 30 → $8 · 31–40 → $4 · > 40 → $2');
  });
  it('renders the replacement bands', () => {
    expect(describeTiers(REPLACEMENT_TIERS)).toBe('≤ 60 → $48 · 61–65 → $42 · 66–75 → $36 · > 75 → $32');
  });
});
