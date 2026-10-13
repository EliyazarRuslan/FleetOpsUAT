import { describe, it, expect } from 'vitest';
import {
  dayHeading,
  groupByDay,
  periodContains,
  periodFor,
  shiftPeriod,
  todaySg,
  weekStart,
} from './period';

describe('periodFor', () => {
  it('spans the whole calendar month', () => {
    expect(periodFor('month', '2026-02-14')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('spans Monday to Sunday for a week', () => {
    // 2026-10-13 is a Tuesday.
    expect(periodFor('week', '2026-10-13')).toEqual({ from: '2026-10-12', to: '2026-10-18' });
  });

  it('is a single day for day scope', () => {
    expect(periodFor('day', '2026-10-13')).toEqual({ from: '2026-10-13', to: '2026-10-13' });
  });
});

describe('shiftPeriod', () => {
  it('steps months, weeks and days', () => {
    expect(shiftPeriod('month', '2026-01-31', 1)).toBe('2026-02-01');
    expect(shiftPeriod('week', '2026-10-15', -1)).toBe('2026-10-05');
    expect(shiftPeriod('day', '2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('weekStart', () => {
  it('maps Sunday back to the preceding Monday', () => {
    expect(weekStart('2026-10-18')).toBe('2026-10-12');
  });
});

describe('todaySg', () => {
  it('uses the Singapore calendar day, not UTC', () => {
    // 2026-10-12 17:30 UTC = 2026-10-13 01:30 SGT
    expect(todaySg(new Date('2026-10-12T17:30:00Z'))).toBe('2026-10-13');
  });
});

describe('periodContains', () => {
  it('is inclusive at both ends', () => {
    const p = { from: '2026-10-12', to: '2026-10-18' };
    expect(periodContains(p, '2026-10-12')).toBe(true);
    expect(periodContains(p, '2026-10-18')).toBe(true);
    expect(periodContains(p, '2026-10-19')).toBe(false);
  });
});

describe('dayHeading', () => {
  it('names today and yesterday', () => {
    expect(dayHeading('2026-10-13', '2026-10-13')).toBe('Today');
    expect(dayHeading('2026-10-12', '2026-10-13')).toBe('Yesterday');
    expect(dayHeading('2026-10-08', '2026-10-13')).toMatch(/Thursday/);
  });
});

describe('groupByDay', () => {
  it('groups consecutive work days and keeps undated rows last', () => {
    const rows = [
      { id: 1, workDate: '2026-10-13' },
      { id: 2, workDate: null },
      { id: 3, workDate: '2026-10-13' },
      { id: 4, workDate: '2026-10-11' },
    ];
    const groups = groupByDay(rows);
    expect(groups.map((g) => g.day)).toEqual(['2026-10-13', '2026-10-11', '']);
    expect(groups[0].rows.map((r) => r.id)).toEqual([1, 3]);
  });

  it('does not mutate the input', () => {
    const rows = [{ workDate: '2026-10-13' }];
    const copy = structuredClone(rows);
    groupByDay(rows);
    expect(rows).toEqual(copy);
  });
});
