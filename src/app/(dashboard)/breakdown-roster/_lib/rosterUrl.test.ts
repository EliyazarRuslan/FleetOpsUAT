import { describe, expect, it } from 'vitest';
import { buildRosterUrl, fmtMonthLabel, isValidMonth, resolveMonth, resolveTab, shiftMonth } from './rosterUrl';

describe('rosterUrl', () => {
  it('resolves known tabs and falls back to roster', () => {
    expect(resolveTab('payout')).toBe('payout');
    expect(resolveTab('rates')).toBe('rates');
    expect(resolveTab(null)).toBe('roster');
    expect(resolveTab('bogus')).toBe('roster');
  });

  it('validates yyyy-mm months', () => {
    expect(isValidMonth('2026-09')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-9')).toBe(false);
    expect(isValidMonth(null)).toBe(false);
    expect(resolveMonth('nope', '2026-01')).toBe('2026-01');
    expect(resolveMonth('2025-12', '2026-01')).toBe('2025-12');
  });

  it('builds the page url', () => {
    expect(buildRosterUrl({ tab: 'payout', month: '2026-09' })).toBe('/breakdown-roster?tab=payout&month=2026-09');
  });

  it('shifts months across year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-09', 0)).toBe('2026-09');
  });

  it('formats the month label', () => {
    expect(fmtMonthLabel('2026-09')).toBe('September 2026');
    expect(fmtMonthLabel('garbage')).toBe('garbage');
  });
});
