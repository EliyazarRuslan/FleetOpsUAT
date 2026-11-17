import { describe, expect, it } from 'vitest';
import { EV_RETURN_TARGET_PCT, evReturnTargetPct, evShortfallPct } from './evShortfall';

describe('evShortfallPct — EV low-battery rule (product owner 2026-11-16)', () => {
  it('targets 80%', () => expect(EV_RETURN_TARGET_PCT).toBe(80));

  it.each([
    // given, returned, owed
    [95, 60, 20],
    [95, 85, 0],
    [95, 80, 0],
    [95, 79, 1],
    [70, 70, 0],
    [70, 65, 5],
    [null, 60, 20],
    [null, 80, 0],
    [95, null, 0],
    [null, null, 0],
    [80, 79, 1],
    [70, 75, 0],
    [0, 0, 0],
    [100, 0, 80],
  ] as const)('given %s / returned %s → %s', (given, returned, owed) => {
    expect(evShortfallPct(given, returned)).toBe(owed);
  });

  it.each([
    [Number.NaN, 60, 20],
    [Number.POSITIVE_INFINITY, 60, 20],
    [120, 60, 20],
    [-5, 60, 20],
    [95, Number.NaN, 0],
    [95, -10, 0],
    [95, 120, 0],
  ] as const)('non-finite or out-of-range reading (given %s / returned %s) → %s, never negative', (given, returned, owed) => {
    expect(evShortfallPct(given, returned)).toBe(owed);
  });

  it('target follows a below-80 hand-out, else 80', () => {
    expect(evReturnTargetPct(null)).toBe(80);
    expect(evReturnTargetPct(95)).toBe(80);
    expect(evReturnTargetPct(80)).toBe(80);
    expect(evReturnTargetPct(70)).toBe(70);
  });
});
