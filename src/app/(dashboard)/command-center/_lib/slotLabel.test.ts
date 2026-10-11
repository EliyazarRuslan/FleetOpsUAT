import { describe, expect, it } from 'vitest';
import { slotRangeLabel } from './slotLabel';

describe('slotRangeLabel', () => {
  it('joins a spaced range with an en dash', () => {
    expect(slotRangeLabel('0930 - 1000')).toBe('0930–1000');
  });
  it('leaves non-range labels alone', () => {
    expect(slotRangeLabel('Breakdown Jobs')).toBe('Breakdown Jobs');
  });
});
