import { describe, it, expect } from 'vitest';
import { deriveNextServicing, parseIntervalMonths, addMonthsIso } from './lastServicing';

describe('addMonthsIso', () => {
  it('adds whole months to a yyyy-mm-dd date', () => {
    expect(addMonthsIso('2026-01-15', 8)).toBe('2026-09-15');
    expect(addMonthsIso('2026-10-07', 7)).toBe('2027-05-07');
  });

  it('clamps to the end of a shorter target month (Excel EDATE)', () => {
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2024-01-31', 1)).toBe('2024-02-29');
  });
});

describe('parseIntervalMonths', () => {
  it('reads the legacy text column', () => {
    expect(parseIntervalMonths('8')).toBe(8);
    expect(parseIntervalMonths(' 12 ')).toBe(12);
    expect(parseIntervalMonths(null)).toBeNull();
    expect(parseIntervalMonths('#N/A')).toBeNull();
    expect(parseIntervalMonths('0')).toBeNull();
  });
});

describe('deriveNextServicing', () => {
  it('derives next date and mileage from the interval columns', () => {
    expect(deriveNextServicing({
      lastKm: 116000, lastDate: '2026-09-20', intervalKm: '10,000', intervalMonths: '8',
    })).toEqual({ nextKm: 126000, nextDate: '2027-05-20' });
  });

  it('leaves a figure null when its interval is unusable', () => {
    expect(deriveNextServicing({
      lastKm: 116000, lastDate: '2026-09-20', intervalKm: '#N/A', intervalMonths: null,
    })).toEqual({ nextKm: null, nextDate: null });
    expect(deriveNextServicing({
      lastKm: 116000, lastDate: '2026-09-20', intervalKm: null, intervalMonths: '8',
    })).toEqual({ nextKm: null, nextDate: '2027-05-20' });
  });
});
