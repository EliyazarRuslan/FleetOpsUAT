import { describe, expect, it } from 'vitest';
import { importedDate, importedInteger, importedPlanFields } from './imported';

describe('legacy servicing text cells', () => {
  it('accepts comma separated whole mileage and trims whitespace', () => {
    expect(importedInteger(' 123,456 ', 0, 9_999_999)).toBe(123456);
    expect(importedInteger('0', 0, 9_999_999)).toBe(0);
  });
  it.each(['', ' ', '#N/A', 'unknown', '10km', '-1', '+1', '1.5', '1e3', '99999999999'])(
    'keeps invalid mileage unknown: %s',
    (value) => {
      expect(importedInteger(value, 0, 9_999_999)).toBeNull();
    }
  );
  it('requires positive bounded intervals', () => {
    expect(importedInteger('0', 1, 120)).toBeNull();
    expect(importedInteger('121', 1, 120)).toBeNull();
    expect(importedInteger('6', 1, 120)).toBe(6);
  });
  it.each(['2026-02-30', '10/09/2026', '', 'undefined', '2026-9-1'])(
    'keeps invalid date unknown: %s',
    (value) => expect(importedDate(value)).toBeNull()
  );
  it('preserves one legacy snapshot with sanitized cells and its source', () => {
    expect(
      importedPlanFields(
        {
          intervalMonths: '6',
          intervalKm: '10,000',
          lastDate: '2026-01-01',
          lastKm: '30,000',
          nextDate: '2026-07-01',
          nextKm: '40,000',
          source: 'Imported fleet servicing',
        },
        '2026-09-10'
      )
    ).toEqual({
      intervalMonths: 6,
      intervalKm: 10000,
      lastDate: '2026-01-01',
      lastKm: 30000,
      nextDate: '2026-07-01',
      nextKm: 40000,
      source: 'Imported fleet servicing',
    });
  });
  it('rejects future last-service dates and malformed fields', () => {
    expect(
      importedPlanFields(
        {
          intervalMonths: -1,
          intervalKm: 'no',
          lastDate: '2027-01-01',
          lastKm: null,
          nextDate: 'N/A',
          nextKm: -2,
        },
        '2026-09-10'
      )
    ).toMatchObject({
      intervalMonths: null,
      intervalKm: null,
      lastDate: null,
      lastKm: null,
      nextDate: null,
      nextKm: null,
    });
  });
});
