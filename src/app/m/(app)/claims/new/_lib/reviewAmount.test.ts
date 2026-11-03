import { describe, expect, it } from 'vitest';
import { reviewAmount } from './reviewAmount';

describe('reviewAmount', () => {
  it('reads a positive SGD amount for review', () => {
    expect(reviewAmount('12.50')).toBe(12.5);
  });
  it('is null until the amount is valid', () => {
    expect(reviewAmount('')).toBeNull();
    expect(reviewAmount('0')).toBeNull();
    expect(reviewAmount('-3')).toBeNull();
    expect(reviewAmount('abc')).toBeNull();
  });
});
