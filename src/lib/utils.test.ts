import { describe, expect, it } from 'vitest';
import { formatCurrency } from './utils';

describe('formatCurrency', () => {
  it('shows dashboard SGD with the sign before the currency', () => {
    expect(formatCurrency(1234.5)).toBe('SGD 1,234.50');
    expect(formatCurrency(-250.25)).toBe('-SGD 250.25');
    expect(formatCurrency(-0.001)).toBe('SGD 0.00');
  });

  it.each([null, undefined, NaN, Infinity])('shows an em dash for %s', amount => {
    expect(formatCurrency(amount)).toBe('—');
  });
});
