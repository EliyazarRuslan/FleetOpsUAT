import { describe, it, expect } from 'vitest';
import { tripAllowanceTotal } from './tripAllowance';

describe('tripAllowanceTotal', () => {
  it('pays $2 per detail when no tier is claimed', () => {
    expect(tripAllowanceTotal(3, 0, 2)).toBe(6);
  });

  it('pays the tier flat — no per-detail base on top', () => {
    expect(tripAllowanceTotal(1, 25, 2)).toBe(25);
    expect(tripAllowanceTotal(4, 40, 2)).toBe(40);
    expect(tripAllowanceTotal(1, 12, 2)).toBe(12);
  });

  it('treats missing or bad detail counts as zero', () => {
    expect(tripAllowanceTotal(0, 0, 2)).toBe(0);
    expect(tripAllowanceTotal(Number.NaN, 0, 2)).toBe(0);
  });
});
