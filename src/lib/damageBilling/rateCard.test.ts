import { describe, expect, it } from 'vitest';
import { DEFAULT_RATES } from './defaultRates';
import { RATE_CATEGORIES } from './types';
import {
  CATEGORY_LABELS, PRICE_TABLE_LABELS, RATE_MAX, UNIT_LABELS, formatGstPercent, groupRatesByCategory, isValidRate,
  parseRateInput, rateInputText,
} from './rateCard';

describe('isValidRate', () => {
  it.each([0, 1, 12.5, 12.34, RATE_MAX])('%s is valid', (n) => expect(isValidRate(n)).toBe(true));
  it.each([-0.01, 12.345, RATE_MAX + 0.01, Number.NaN, Number.POSITIVE_INFINITY])('%s is invalid', (n) => {
    expect(isValidRate(n)).toBe(false);
  });
  it('tolerates float noise on 2 dp values (0.1 + 0.2)', () => expect(isValidRate(0.1 + 0.2)).toBe(true));
  it('accepts 2 dp values that are not exact in binary', () => expect(isValidRate(19.99)).toBe(true));
});

describe('parseRateInput', () => {
  it('blank = price needed (null)', () => {
    expect(parseRateInput('')).toEqual({ ok: true, rate: null });
    expect(parseRateInput('   ')).toEqual({ ok: true, rate: null });
  });
  it('parses a valid amount', () => expect(parseRateInput(' 225.50 ')).toEqual({ ok: true, rate: 225.5 }));
  it.each(['abc', '-1', '1.234', '100000.01', '1e3x'])('rejects %j', (s) => expect(parseRateInput(s).ok).toBe(false));
});

describe('groupRatesByCategory', () => {
  it('groups in vocabulary order and keeps sort order inside a group', () => {
    const shuffled = [...DEFAULT_RATES].reverse();
    const groups = groupRatesByCategory(shuffled);
    expect(groups.map((g) => g.category)).toEqual(RATE_CATEGORIES.filter((c) => DEFAULT_RATES.some((r) => r.category === c)));
    for (const g of groups) {
      const sorts = g.rates.map((r) => r.sort);
      expect(sorts).toEqual([...sorts].sort((a, b) => a - b));
    }
  });
  it('skips empty categories and does not mutate its input', () => {
    const input = [DEFAULT_RATES[0]];
    const before = [...input];
    expect(groupRatesByCategory(input)).toHaveLength(1);
    expect(input).toEqual(before);
  });
});

describe('labels', () => {
  it('covers every category and unit', () => {
    for (const c of RATE_CATEGORIES) expect(CATEGORY_LABELS[c]).toBeTruthy();
    for (const r of DEFAULT_RATES) expect(UNIT_LABELS[r.unit]).toBeTruthy();
    for (const r of DEFAULT_RATES) expect(PRICE_TABLE_LABELS[r.priceTable]).toBeTruthy();
  });
  it('formats GST and editor text', () => {
    expect(formatGstPercent(0.09)).toBe('9%');
    expect(formatGstPercent(0.075)).toBe('7.5%');
    expect(rateInputText(null)).toBe('');
    expect(rateInputText(225)).toBe('225.00');
  });
});
