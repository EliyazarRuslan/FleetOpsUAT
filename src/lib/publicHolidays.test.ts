import { describe, expect, it } from 'vitest';
import { weekdayOf } from './publicHolidays';

describe('weekdayOf', () => {
  it('names the weekday of a calendar date without timezone drift', () => {
    expect(weekdayOf('2026-08-10')).toBe('Mon');
    expect(weekdayOf('2026-12-25')).toBe('Fri');
    expect(weekdayOf('2026-01-01')).toBe('Thu');
  });
});
