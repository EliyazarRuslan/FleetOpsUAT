import { describe, expect, it } from 'vitest';
import { fmtCount, fmtInt, fmtMoney, fmtMoneyCompact, fmtMoneyExact, fmtMoneyShort, fmtMoneyAxis, fmtMoneyLegacy, plural } from './number';

describe('plural', () => {
  it('uses the singular for exactly one', () => {
    expect(plural(1, 'vehicle')).toBe('vehicle');
    expect(plural(0, 'vehicle')).toBe('vehicles');
    expect(plural(2, 'vehicle')).toBe('vehicles');
  });
  it('takes an explicit plural form', () => {
    expect(plural(3, 'entry', 'entries')).toBe('entries');
    expect(plural(1, 'entry', 'entries')).toBe('entry');
  });
});

describe('fmtInt', () => {
  it('adds thousands separators and rounds', () => {
    expect(fmtInt(1234567)).toBe('1,234,567');
    expect(fmtInt(999)).toBe('999');
    expect(fmtInt(12.6)).toBe('13');
    expect(fmtInt(-0.4)).toBe('0');
    expect(fmtInt(-4500)).toBe('-4,500');
  });
  it('accepts numeric strings and falls back on junk', () => {
    expect(fmtInt('2500')).toBe('2,500');
    expect(fmtInt(null)).toBe('—');
    expect(fmtInt('abc', '')).toBe('');
  });
});

describe('fmtCount', () => {
  it('joins the formatted number with the right noun', () => {
    expect(fmtCount(1, 'vehicle')).toBe('1 vehicle');
    expect(fmtCount(0, 'job')).toBe('0 jobs');
    expect(fmtCount(1500, 'entry', 'entries')).toBe('1,500 entries');
  });
});

describe('fmtMoney', () => {
  it.each([
    [1234.5, 'SGD 1,234.50'],
    ['1234.5', 'SGD 1,234.50'],
    ['40', 'SGD 40.00'],
    [0, 'SGD 0.00'],
    [-0, 'SGD 0.00'],
    [-0.001, 'SGD 0.00'],
    [-0.005, '-SGD 0.01'],
    [-250.25, '-SGD 250.25'],
    [999_950, 'SGD 999,950.00'],
    [1e12, 'SGD 1,000,000,000,000.00'],
  ] as const)('matches the exact KPI label for %s', (value, expected) => {
    expect(fmtMoney(value)).toBe(expected);
    expect(fmtMoneyExact(value)).toBe(expected);
  });

  it.each([null, undefined, '', '  ', 'abc', Number.NaN, Number.POSITIVE_INFINITY])('falls back for %s', value => {
    expect(fmtMoney(value)).toBe('—');
    expect(fmtMoney(value, '-')).toBe('-');
  });
});

describe('fmtMoneyLegacy', () => {
  it('preserves dollar amounts, signs and fallbacks outside the dashboard', () => {
    expect(fmtMoneyLegacy(1234.5)).toBe('$1,234.50');
    expect(fmtMoneyLegacy(-250.25)).toBe('-$250.25');
    expect(fmtMoneyLegacy(-0.001)).toBe('-$0.00');
    expect(fmtMoneyLegacy(null)).toBe('—');
    expect(fmtMoneyLegacy('abc', '')).toBe('');
  });
});

describe('fmtMoneyCompact', () => {
  it('shows exact SGD below 100,000 and scales larger amounts', () => {
    expect(fmtMoneyCompact(99999.5)).toBe('SGD 99,999.50');
    expect(fmtMoneyCompact(123456)).toBe('SGD 123.5k');
    expect(fmtMoneyCompact(2450000)).toBe('SGD 2.45M');
    expect(fmtMoneyCompact(1.2e9)).toBe('SGD 1.20B');
    expect(fmtMoneyCompact(-2450000)).toBe('-SGD 2.45M');
    expect(fmtMoneyCompact(null)).toBe('—');
  });

  it('keeps signs, precision at each threshold and grouping beyond billions', () => {
    expect(fmtMoneyCompact('-1234.56')).toBe('-SGD 1,234.56');
    expect(fmtMoneyCompact(-0.001)).toBe('SGD 0.00');
    expect(fmtMoneyCompact('-100000')).toBe('-SGD 100.0k');
    expect(fmtMoneyCompact(1e6)).toBe('SGD 1.00M');
    expect(fmtMoneyCompact(1e9)).toBe('SGD 1.00B');
    expect(fmtMoneyCompact(1.234e12)).toBe('SGD 1,234.00B');
  });

  it.each([
    [999_949.99, 'SGD 999.9k'],
    [999_950, 'SGD 1.00M'],
    [-999_950, '-SGD 1.00M'],
    [999_994_999.99, 'SGD 999.99M'],
    [999_995_000, 'SGD 1.00B'],
    [-999_995_000, '-SGD 1.00B'],
  ] as const)('promotes %s only when its rounded unit reaches 1,000', (value, expected) => {
    expect(fmtMoneyCompact(value)).toBe(expected);
  });

  it.each([undefined, '', '  ', 'abc', 'Infinity', NaN, Infinity])('falls back for %s', value => {
    expect(fmtMoneyCompact(value, 'unknown')).toBe('unknown');
  });
});

describe('short dashboard money labels', () => {
  it('omits cents only on whole amounts', () => {
    expect(fmtMoneyShort(0)).toBe('SGD 0');
    expect(fmtMoneyShort(-1234)).toBe('-SGD 1,234');
    expect(fmtMoneyShort('1234.50')).toBe('SGD 1,234.50');
    expect(fmtMoneyShort(null)).toBe('—');
  });

  it('keeps chart ticks in whole dollars or thousands at the existing precision', () => {
    expect(fmtMoneyAxis(12.6)).toBe('SGD 13');
    expect(fmtMoneyAxis(1000)).toBe('SGD 1.0k');
    expect(fmtMoneyAxis(-1250)).toBe('-SGD 1.3k');
    expect(fmtMoneyAxis(999_499)).toBe('SGD 999k');
    expect(fmtMoneyAxis(999_500)).toBe('SGD 1.00M');
    expect(fmtMoneyAxis(-999_500)).toBe('-SGD 1.00M');
    expect(fmtMoneyAxis(10500)).toBe('SGD 11k');
  });
});
