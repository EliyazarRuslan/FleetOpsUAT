import { describe, it, expect } from 'vitest';
import { tierAvailability, ineligibleSelectedTiers, type ClaimEligibilityState } from './claimEligibility';

const ready = (allowedTier: ClaimEligibilityState['allowedTier'], reason: string | null = null): ClaimEligibilityState =>
  ({ status: 'ready', allowedTier, reason, ordinal: 6 });

describe('tierAvailability', () => {
  it('enables only the allowed tier', () => {
    expect(tierAvailability('claim40', ready('claim40'))).toEqual({ enabled: true });
    expect(tierAvailability('claim25', ready('claim40')).enabled).toBe(false);
  });
  it('keeps the SRT $32 tier governed only by the lock', () => {
    expect(tierAvailability('claim32', ready(null)).enabled).toBe(true);
    expect(tierAvailability('claim32', { status: 'offline', allowedTier: null, reason: null, ordinal: null }).enabled).toBe(true);
  });
  it('disables governed tiers until eligibility is known', () => {
    expect(tierAvailability('claim12', { status: 'loading', allowedTier: null, reason: null, ordinal: null }).enabled).toBe(false);
    expect(tierAvailability('claim12', { status: 'offline', allowedTier: null, reason: null, ordinal: null }).enabled).toBe(false);
  });
});

describe('ineligibleSelectedTiers', () => {
  const form = { claim12: false, claim25: true, claim32: false, claim40: false };
  it('flags a drafted tier the visit no longer allows', () => {
    expect(ineligibleSelectedTiers(form, ready('claim40'))).toEqual(['claim25']);
  });
  it('flags nothing before eligibility is known or when allowed', () => {
    expect(ineligibleSelectedTiers(form, { status: 'loading', allowedTier: null, reason: null, ordinal: null })).toEqual([]);
    expect(ineligibleSelectedTiers(form, ready('claim25'))).toEqual([]);
  });
});
