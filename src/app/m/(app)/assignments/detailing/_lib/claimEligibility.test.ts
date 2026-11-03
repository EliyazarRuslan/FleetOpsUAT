import { describe, it, expect } from 'vitest';
import {
  tierAvailability, ineligibleSelectedTiers, effectiveClaims, claimPayload, earlyJobHint, earlyJobLock, type ClaimEligibilityState,
} from './claimEligibility';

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
  it('files an eligible tier flat, without the per-detail base', () => {
    expect(claimPayload(drafted, ready('claim25'))).toEqual({ majorJobClaim: '25', totalTripAllowance: 25 });
  });
  it('keeps the form as-is before the server answers, and never touches $32', () => {
    const loading: ClaimEligibilityState = { status: 'loading', allowedTier: null, reason: null, ordinal: null };
    expect(claimPayload(drafted, loading)).toEqual({ majorJobClaim: '25', totalTripAllowance: 25 });
    expect(claimPayload({ ...drafted, claim25: false, claim32: true }, ready(null))).toEqual({ majorJobClaim: '32', totalTripAllowance: 32 });
  });
});

const v = (state: 'SCHEDULED' | 'ON_TIME' | 'LATE' | 'RESTORED' | 'UNTAGGED') =>
  ({ state, departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false });
const plain = { claim12: false, claim25: false, claim32: false, claim40: false, numberOfDetail: '1' };

describe('Early Job lock (D7)', () => {
  it('ticks and files the $25 while SCHEDULED / ON_TIME / RESTORED — even offline', () => {
    const offline: ClaimEligibilityState = { status: 'offline', allowedTier: null, reason: null, ordinal: null, earlyJob: v('SCHEDULED') };
    expect(earlyJobLock(offline)).toBe(true);
    expect(claimPayload(plain, offline)).toEqual({ majorJobClaim: '25', totalTripAllowance: 25 });
    expect(tierAvailability('claim25', offline).enabled).toBe(false);
    expect(claimPayload({ ...plain, claim12: true }, { ...ready('claim25'), earlyJob: v('ON_TIME') }))
      .toEqual({ majorJobClaim: '25', totalTripAllowance: 25 });
    expect(claimPayload(plain, { ...ready('claim25'), earlyJob: v('RESTORED') }))
      .toEqual({ majorJobClaim: '25', totalTripAllowance: 25 });
  });

  it('lets a higher rule tier win: an allowed $40 is not forced down to $25', () => {
    const e: ClaimEligibilityState = { ...ready('claim40'), earlyJob: v('ON_TIME') };
    expect(earlyJobLock(e)).toBe(false);
    expect(tierAvailability('claim40', e).enabled).toBe(true);
    expect(claimPayload({ ...plain, claim40: true }, e)).toEqual({ majorJobClaim: '40', totalTripAllowance: 40 });
    expect(earlyJobLock({ ...ready('claim40'), earlyJob: v('SCHEDULED') })).toBe(false);
  });

  it('releases the lock when held or untagged', () => {
    expect(earlyJobLock({ ...ready(null), earlyJob: v('LATE') })).toBe(false);
    expect(claimPayload(plain, { ...ready(null), earlyJob: v('UNTAGGED') })).toEqual({ majorJobClaim: undefined, totalTripAllowance: 2 });
  });

  it('explains it', () => {
    expect(earlyJobHint(v('SCHEDULED'))).toBe('Depart before 08:30 to keep the $25.');
    expect(earlyJobHint(v('ON_TIME'))).toBe('Early Job $25 kept.');
    expect(earlyJobHint(v('RESTORED'))).toBe('Early Job $25 kept.');
    expect(earlyJobHint(v('LATE'))).toBeNull();
    expect(earlyJobHint(null)).toBeNull();
  });
});
