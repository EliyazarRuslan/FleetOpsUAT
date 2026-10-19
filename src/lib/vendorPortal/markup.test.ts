import { describe, expect, it } from 'vitest';
import { MARKUP_FACTORS, carryMarkup, customerLine, customerTotals, isMarkupFactor, marginOf } from './markup';

describe('isMarkupFactor', () => {
  it('accepts exactly 1.3 and 1.5', () => {
    expect(MARKUP_FACTORS).toEqual([1.3, 1.5]);
    expect(isMarkupFactor(1.3)).toBe(true);
    expect(isMarkupFactor(1.5)).toBe(true);
  });
  it.each([[1.4], ['1.3'], [Number.NaN], [null], [undefined], [1], [1.30001], [Infinity]])('rejects %s', (v) => {
    expect(isMarkupFactor(v)).toBe(false);
  });
});

describe('customerLine', () => {
  it('rounds the unit price to cents before multiplying by quantity', () => {
    // 10.01 × 1.3 = 13.013 → 13.01; × 3 = 39.03 (not 39.039 → 39.04)
    expect(customerLine(10.01, 3, 1.3)).toEqual({ customerUnitPrice: 13.01, customerTotal: 39.03 });
  });
  it('rounds half-up without float noise', () => {
    // 1.05 × 1.5 = 1.575 (float 1.5750000000000002 / 1.574999…) → 1.58
    expect(customerLine(1.05, 1, 1.5).customerUnitPrice).toBe(1.58);
    // 0.35 × 1.3 = 0.455 → 0.46
    expect(customerLine(0.35, 1, 1.3).customerUnitPrice).toBe(0.46);
  });
  it('handles fractional quantities', () => {
    expect(customerLine(80, 1.5, 1.5)).toEqual({ customerUnitPrice: 120, customerTotal: 180 });
  });
  it('zero price stays zero', () => {
    expect(customerLine(0, 2, 1.3)).toEqual({ customerUnitPrice: 0, customerTotal: 0 });
  });
});

describe('customerTotals', () => {
  it('is null while any line is unpriced', () => {
    expect(customerTotals([{ customerTotal: 10 }, { customerTotal: null }])).toBeNull();
  });
  it('is null for no lines', () => {
    expect(customerTotals([])).toBeNull();
  });
  it('sums lines and adds 9% GST', () => {
    expect(customerTotals([{ customerTotal: 39.03 }, { customerTotal: 180 }])).toEqual({
      subtotal: 219.03, taxAmount: 19.71, totalAmount: 238.74,
    });
  });
  it('does not mutate its input', () => {
    const lines = Object.freeze([Object.freeze({ customerTotal: 1 })]);
    expect(() => customerTotals(lines)).not.toThrow();
  });
});

describe('marginOf', () => {
  it('amount and percent over vendor cost, 1 dp', () => {
    expect(marginOf(200, 280)).toEqual({ amount: 80, percent: 40 });
    expect(marginOf(300, 400)).toEqual({ amount: 100, percent: 33.3 });
  });
  it('percent null when vendor subtotal is 0', () => {
    expect(marginOf(0, 0)).toEqual({ amount: 0, percent: null });
  });
  it('rounds the amount to cents', () => {
    expect(marginOf(0.1, 0.3).amount).toBe(0.2);
  });
});

describe('carryMarkup', () => {
  const old = (o: Partial<{ itemType: string; description: string; quantity: number; unitPrice: number; markupFactor: number | null }>) => ({
    itemType: 'material', description: 'Pad', quantity: 1, unitPrice: 10, markupFactor: 1.5, ...o,
  });
  const line = (o: Partial<{ itemType: string; description: string; quantity: number; unitPrice: number }> = {}) => ({
    itemType: 'material', description: 'Pad', quantity: 1, unitPrice: 10, ...o,
  });

  it('carries the factor for an unchanged line (case / spacing insensitive)', () => {
    expect(carryMarkup([old({})], [line({ description: '  pad ' })])).toEqual([1.5]);
  });
  it.each([
    ['quantity', { quantity: 2 }], ['unit price', { unitPrice: 10.01 }], ['type', { itemType: 'labor' }], ['description', { description: 'Pads' }],
  ])('a changed %s starts unpriced', (_l, change) => {
    expect(carryMarkup([old({})], [line(change)])).toEqual([null]);
  });
  it('each old line is used once; duplicates pair in order', () => {
    expect(carryMarkup([old({ markupFactor: 1.3 }), old({ markupFactor: 1.5 })], [line(), line(), line()])).toEqual([1.3, 1.5, null]);
  });
  it('ignores old lines without a valid factor', () => {
    expect(carryMarkup([old({ markupFactor: null }), old({ markupFactor: 1.4 })], [line()])).toEqual([null]);
  });
});
