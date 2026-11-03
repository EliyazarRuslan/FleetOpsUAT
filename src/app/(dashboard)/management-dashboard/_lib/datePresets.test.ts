import { describe, expect, it } from 'vitest';
import { parseWindow } from '@/server/managementDashboard/filters';
import { DATE_PRESETS, detectPreset, fullMonthRange, monthRange, presetRange, weekStart, type RangeState } from './datePresets';

const TODAY = '2026-10-08'; // a Thursday
const current: RangeState = { month: '2026-08' };

/** The params the page sends, run through the server's own parser. */
function serverWindow(range: RangeState) {
  const sp = new URLSearchParams({ month: range.month });
  if (range.from) sp.set('from', range.from);
  if (range.to) sp.set('to', range.to);
  return parseWindow(sp, TODAY);
}

describe('weekStart', () => {
  it('returns the Monday of the week, Sunday belonging to the week before', () => {
    expect(weekStart('2026-10-08')).toBe('2026-10-05');
    expect(weekStart('2026-10-05')).toBe('2026-10-05');
    expect(weekStart('2026-10-11')).toBe('2026-10-05');
    expect(weekStart('2026-10-01')).toBe('2026-09-28');
  });
});

describe('monthRange', () => {
  it('handles short months and leap years', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('presetRange', () => {
  it('maps every preset onto a window the server accepts', () => {
    for (const { key } of DATE_PRESETS) {
      expect(() => serverWindow(presetRange(key, current, TODAY))).not.toThrow();
    }
  });
  it('anchors today / week / month-to-date on SGT today', () => {
    expect(presetRange('today', current, TODAY)).toEqual({ month: '2026-10', from: TODAY, to: TODAY });
    expect(presetRange('week', current, TODAY)).toEqual({ month: '2026-10', from: '2026-10-05', to: TODAY });
    expect(presetRange('mtd', current, TODAY)).toEqual({ month: '2026-10', from: '2026-10-01', to: TODAY });
  });
  it('keeps the month on screen for full month and leaves custom untouched', () => {
    expect(presetRange('full', current, TODAY)).toEqual({ month: '2026-08', from: '2026-08-01', to: '2026-08-31' });
    expect(serverWindow(presetRange('full', current, TODAY))).toMatchObject({ from: '2026-08-01', to: '2026-08-31', month: '2026-08' });
    expect(presetRange('custom', current, TODAY)).toBe(current);
  });
  it('lets a week straddle the month boundary', () => {
    expect(serverWindow(presetRange('week', current, '2026-10-01'))).toMatchObject({ from: '2026-09-28', to: '2026-10-01' });
  });
});

describe('detectPreset', () => {
  it('round trips every non-custom preset', () => {
    for (const key of ['today', 'week', 'mtd', 'full'] as const) {
      expect(detectPreset(presetRange(key, current, TODAY), TODAY)).toBe(key);
    }
  });
  it('reads a bare month as the full month and anything else as custom', () => {
    expect(detectPreset({ month: '2026-08' }, TODAY)).toBe('full');
    expect(detectPreset(fullMonthRange('2026-10'), TODAY)).toBe('full');
    expect(detectPreset({ month: '2026-10', from: '2026-10-03' }, TODAY)).toBe('custom');
    expect(detectPreset({ month: '2026-10', from: '2026-09-15', to: '2026-10-02' }, TODAY)).toBe('custom');
  });
  it('prefers month to date when it coincides with this week', () => {
    expect(detectPreset({ month: '2026-06', from: '2026-06-01', to: '2026-06-03' }, '2026-06-03')).toBe('mtd');
  });
});
