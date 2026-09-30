import { describe, it, expect } from 'vitest';
import { tierAvailability, ineligibleSelectedTiers, effectiveClaims, claimPayload, type ClaimEligibilityState } from './claimEligibility';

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

describe('effectiveClaims / claimPayload', () => {
  const drafted = { claim12: false, claim25: true, claim32: false, claim40: false, numberOfDetail: '1' };
  it('drops a drafted tier the visit no longer qualifies for and re-derives the total', () => {
    expect(effectiveClaims(drafted, ready('claim40'))).toMatchObject({ claim25: false, totalTripAllowance: '2' });
    expect(claimPayload(drafted, ready('claim40'))).toEqual({ majorJobClaim: undefined, totalTripAllowance: 2 });
  });
  it('files an eligible tier on top of the per-detail base', () => {
    expect(claimPayload(drafted, ready('claim25'))).toEqual({ majorJobClaim: '25', totalTripAllowance: 27 });
  });
  it('keeps the form as-is before the server answers, and never touches $32', () => {
    const loading: ClaimEligibilityState = { status: 'loading', allowedTier: null, reason: null, ordinal: null };
    expect(claimPayload(drafted, loading)).toEqual({ majorJobClaim: '25', totalTripAllowance: 27 });
    expect(claimPayload({ ...drafted, claim25: false, claim32: true }, ready(null))).toEqual({ majorJobClaim: '32', totalTripAllowance: 34 });
  });
});
