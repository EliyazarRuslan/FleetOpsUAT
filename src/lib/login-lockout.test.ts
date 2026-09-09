import { describe, it, expect } from 'vitest';
import { lockoutAfterFailure, lockState } from './login-lockout';

describe('lockoutAfterFailure', () => {
  it.each([
    [0, 1, 0, false],
    [3, 4, 0, false],
    [4, 5, 60, false],
    [6, 7, 60, false],
    [7, 8, 300, false],
    [8, 9, 300, false],
    [9, 10, 1800, false],
    [13, 14, 1800, false],
    [14, 15, 0, true],
    [40, 41, 0, true],
  ])('after %i prior failures → count %i, lock %is, permanent=%s', (prev, count, seconds, permanent) => {
    expect(lockoutAfterFailure(prev)).toEqual({ failedCount: count, lockSeconds: seconds, permanent });
  });

  it('treats negative / NaN counters as zero', () => {
    expect(lockoutAfterFailure(-3).failedCount).toBe(1);
    expect(lockoutAfterFailure(Number.NaN).failedCount).toBe(1);
  });
});

describe('lockState', () => {
  const now = new Date('2026-09-08T10:00:00+08:00');
  it('none when null or in the past', () => {
    expect(lockState(null, now)).toBe('none');
    expect(lockState('2026-09-08T09:59:00+08:00', now)).toBe('none');
  });
  it('temporary when in the future', () => {
    expect(lockState('2026-09-08T10:05:00+08:00', now)).toBe('temporary');
    expect(lockState(new Date('2026-09-08T10:05:00+08:00'), now)).toBe('temporary');
  });
  it('permanent for the 9999 sentinel', () => {
    expect(lockState('9999-12-31T00:00:00', now)).toBe('permanent');
  });
});
