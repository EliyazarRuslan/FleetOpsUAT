import { describe, expect, it } from 'vitest';
import { fmtCount, fmtInt, fmtMoney, fmtMoneyCompact, plural } from './number';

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
  it('renders dollars with separators and two decimals', () => {
    expect(fmtMoney(1234.5)).toBe('$1,234.50');
    expect(fmtMoney(0)).toBe('$0.00');
    expect(fmtMoney('40')).toBe('$40.00');
  });
  it('puts the sign before the symbol', () => {
    expect(fmtMoney(-250.25)).toBe('-$250.25');
  });
  it('falls back for missing amounts', () => {
    expect(fmtMoney(null)).toBe('—');
    expect(fmtMoney(undefined, '-')).toBe('-');
    expect(fmtMoney('n/a')).toBe('—');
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
