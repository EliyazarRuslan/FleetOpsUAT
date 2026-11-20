import { describe, expect, it } from 'vitest';
import { HELD_RECHECK_MIN, isExhausted, MAX_ATTEMPTS, RETRY_DELAYS_MIN, retryDelayMinutes } from './backoff';

describe('retry schedule', () => {
  it('steps up then plateaus at 60 minutes', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 40].map(retryDelayMinutes)).toEqual([1, 2, 5, 15, 30, 60, 60, 60]);
  });

  it('treats attempts below 1 as the first retry', () => {
    expect(retryDelayMinutes(0)).toBe(1);
    expect(retryDelayMinutes(-3)).toBe(1);
  });

  it('is exhausted at MAX_ATTEMPTS', () => {
    expect(isExhausted(11)).toBe(false);
    expect(isExhausted(12)).toBe(true);
  });

  it('exposes the schedule constants', () => {
    expect(RETRY_DELAYS_MIN).toEqual([1, 2, 5, 15, 30, 60]);
    expect(MAX_ATTEMPTS).toBe(12);
    expect(HELD_RECHECK_MIN).toBe(30);
  });
});
