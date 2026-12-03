import { describe, it, expect } from 'vitest';
import {
  isOffHoursStart,
  allowedTier,
  enforceTier,
  ineligibleReason,
  MIN_VISIT_ORDINAL,
} from './claimEligibility';

// ISO instants for SGT wall times on 2026-09-29 (SGT = UTC+8).
const sgt = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 8, 29, h - 8, m)).toISOString();
};

describe('isOffHoursStart', () => {
  it('is true before 09:00 and from 16:30 SGT', () => {
    expect(isOffHoursStart(sgt('08:59'))).toBe(true);
    expect(isOffHoursStart(sgt('16:30'))).toBe(true);
    expect(isOffHoursStart(sgt('21:15'))).toBe(true);
  });
  it('is false within 09:00–16:29 SGT', () => {
    expect(isOffHoursStart(sgt('09:00'))).toBe(false);
    expect(isOffHoursStart(sgt('12:00'))).toBe(false);
    expect(isOffHoursStart(sgt('16:29'))).toBe(false);
  });
  it('is false without a start time', () => {
    expect(isOffHoursStart(null)).toBe(false);
    expect(isOffHoursStart('not a date')).toBe(false);
  });
});

describe('allowedTier', () => {
  const early = sgt('08:10');
  it('needs the 5th visit AND an off-hours start', () => {
    expect(allowedTier({ ordinal: 4, startedAt: early, outcome: 'COMPLETED' })).toBeNull();
    expect(allowedTier({ ordinal: 7, startedAt: sgt('11:00'), outcome: 'COMPLETED' })).toBeNull();
  });
  it('allows $25 for a full 5th visit and $40 from the 6th', () => {
    expect(MIN_VISIT_ORDINAL).toBe(5);
    expect(allowedTier({ ordinal: 5, startedAt: early, outcome: 'COMPLETED' })).toBe('claim25');
    expect(allowedTier({ ordinal: 6, startedAt: early, outcome: 'COMPLETED' })).toBe('claim40');
    expect(allowedTier({ ordinal: 9, startedAt: sgt('17:00'), outcome: 'COMPLETED' })).toBe('claim40');
  });
  it('allows only $12 for a failed visit', () => {
    expect(allowedTier({ ordinal: 5, startedAt: early, outcome: 'FAILED' })).toBe('claim12');
    expect(allowedTier({ ordinal: 8, startedAt: early, outcome: 'FAILED' })).toBe('claim12');
  });
});

describe('enforceTier', () => {
  it('keeps an allowed tier', () => {
    expect(enforceTier('claim40', 'claim40')).toEqual({ tier: 'claim40', adjusted: false });
  });
  it('lowers a dearer tier to the allowed one', () => {
    expect(enforceTier('claim40', 'claim25')).toEqual({ tier: 'claim25', adjusted: true });
  });
  it('drops a tier when nothing is allowed or the allowed one is dearer', () => {
    expect(enforceTier('claim25', null)).toEqual({ tier: null, adjusted: true });
    expect(enforceTier('claim12', 'claim25')).toEqual({ tier: null, adjusted: true });
  });
  it('is a no-op without a requested tier', () => {
    expect(enforceTier(null, 'claim40')).toEqual({ tier: null, adjusted: false });
  });
});

describe('ineligibleReason', () => {
  it('explains the Job count first', () => {
    expect(ineligibleReason({ ordinal: 3, startedAt: sgt('08:00'), outcome: 'COMPLETED' }))
      .toBe('Unlocks from Job 5 of the day — this is Job 3.');
  });
  it('names an Early Job visit as Job 0', () => {
    expect(ineligibleReason({ ordinal: 0, startedAt: sgt('08:00'), outcome: 'COMPLETED' }))
      .toBe('Early Job visit (Job 0) — it pays the Early Job $25, not a visit tier.');
  });
  it('then the start time', () => {
    expect(ineligibleReason({ ordinal: 6, startedAt: sgt('10:12'), outcome: 'COMPLETED' }))
      .toBe('Unlocks only for a visit started before 09:00 or from 16:30 — this one started 10:12.');
  });
  it('covers a visit that was never started', () => {
    expect(ineligibleReason({ ordinal: 6, startedAt: null, outcome: 'COMPLETED' }))
      .toMatch(/no Start time/);
  });
  it('is null when eligible', () => {
    expect(ineligibleReason({ ordinal: 5, startedAt: sgt('08:00'), outcome: 'COMPLETED' })).toBeNull();
  });
});

describe('Same Trip follower', () => {
  const follower = { ordinal: 9, startedAt: sgt('07:00'), outcome: 'COMPLETED' as const, sameTrip: true };
  it('allows no tier even on a Job 5+ off-hours start', () => {
    expect(allowedTier(follower)).toBeNull();
    expect(allowedTier({ ...follower, outcome: 'FAILED' })).toBeNull();
  });
  it('explains the trip pays once, before the Job 0 / Job N branches', () => {
    const msg = 'Same trip as another job \u2014 the trip pays once.';
    expect(ineligibleReason(follower)).toBe(msg);
    expect(ineligibleReason({ ...follower, ordinal: 0 })).toBe(msg);
    expect(ineligibleReason({ ...follower, ordinal: 2 })).toBe(msg);
  });
  it('sameTrip false behaves as before', () => {
    expect(allowedTier({ ...follower, sameTrip: false })).toBe('claim40');
  });
});
