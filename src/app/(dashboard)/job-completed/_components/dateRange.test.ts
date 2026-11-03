import { describe, expect, it } from 'vitest';
import { dateRangeError } from './dateRange';

describe('dateRangeError', () => {
  it('accepts an open or ordered range', () => {
    expect(dateRangeError('', '')).toBeNull();
    expect(dateRangeError('2026-10-01', '')).toBeNull();
    expect(dateRangeError('', '2026-10-01')).toBeNull();
    expect(dateRangeError('2026-10-01', '2026-10-01')).toBeNull();
    expect(dateRangeError('2026-10-01', '2026-10-31')).toBeNull();
  });
  it('blocks From after To', () => {
    expect(dateRangeError('2026-10-31', '2026-10-01')).toBe('“Job date to” must be on or after “Job date from”.');
  });
});
