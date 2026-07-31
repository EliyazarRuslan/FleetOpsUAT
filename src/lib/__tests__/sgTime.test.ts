import { describe, it, expect } from 'vitest';
import {
  todaySg,
  sgDateString,
  monthSg,
  addDaysIso,
  sgMinutesOfDay,
  sgDayRange,
  resolveSgDateParam,
  fmtSgDate,
  fmtSgDateTime,
  fmtSgTime,
  fmtIsoDate,
  fmtIsoDayLabel,
  isIsoDateString,
} from '../sgTime';

/**
 * The window these tests exist for: 00:00–07:59 SGT, when the UTC calendar
 * date is still the previous day. Every assertion below uses an instant in
 * that window, because that is precisely where a UTC-derived date string is
 * off by one and where the old `toISOString().slice(0, 10)` derivations broke.
 */
const EARLY_MORNING_SGT = new Date('2026-07-30T17:00:00Z'); // 31 Jul 01:00 SGT
const JUST_BEFORE_MIDNIGHT_SGT = new Date('2026-07-30T15:59:00Z'); // 30 Jul 23:59 SGT
const AFTER_0800_SGT = new Date('2026-07-30T02:00:00Z'); // 30 Jul 10:00 SGT

describe('sgDateString / todaySg', () => {
  it('reports the SGT date, not the UTC date, before 08:00 SGT', () => {
    expect(EARLY_MORNING_SGT.toISOString().slice(0, 10)).toBe('2026-07-30'); // the bug
    expect(sgDateString(EARLY_MORNING_SGT)).toBe('2026-07-31'); // the fix
  });

  it('does not roll the date forward at 23:59 SGT', () => {
    expect(sgDateString(JUST_BEFORE_MIDNIGHT_SGT)).toBe('2026-07-30');
  });

  it('agrees with the UTC date once past 08:00 SGT', () => {
    expect(sgDateString(AFTER_0800_SGT)).toBe('2026-07-30');
  });

  it('crosses the year boundary in SGT terms', () => {
    // 31 Dec 2026 18:00 UTC is already 1 Jan 2027 02:00 in Singapore.
    expect(sgDateString(new Date('2026-12-31T18:00:00Z'))).toBe('2027-01-01');
  });

  it('todaySg defaults to now and accepts an injected instant', () => {
    expect(todaySg(EARLY_MORNING_SGT)).toBe('2026-07-31');
    expect(todaySg()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('monthSg', () => {
  it('buckets into the SGT month across a month boundary', () => {
    // 31 Jul 2026 17:00 UTC is 1 Aug 2026 01:00 SGT.
    expect(monthSg(new Date('2026-07-31T17:00:00Z'))).toBe('2026-08');
    expect(monthSg(EARLY_MORNING_SGT)).toBe('2026-07');
  });
});

describe('addDaysIso', () => {
  it('shifts whole days without drifting', () => {
    expect(addDaysIso('2026-07-31', 1)).toBe('2026-08-01');
    expect(addDaysIso('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('sgMinutesOfDay', () => {
  it('reads the Singapore wall clock, not the UTC clock', () => {
    expect(sgMinutesOfDay(EARLY_MORNING_SGT)).toBe(60); // 01:00 SGT
    expect(sgMinutesOfDay(new Date('2026-07-30T07:00:00Z'))).toBe(15 * 60); // 15:00 SGT
  });
});

describe('sgDayRange', () => {
  it('bounds the SGT calendar day as UTC instants', () => {
    const { start, end } = sgDayRange('2026-07-30');
    expect(start.toISOString()).toBe('2026-07-29T16:00:00.000Z');
    expect(end.toISOString()).toBe('2026-07-30T16:00:00.000Z');
  });

  it('includes an instant at 01:00 SGT in that SGT day, not the UTC one', () => {
    const { start, end } = sgDayRange('2026-07-31');
    expect(EARLY_MORNING_SGT >= start && EARLY_MORNING_SGT < end).toBe(true);
    const july30 = sgDayRange('2026-07-30');
    expect(EARLY_MORNING_SGT >= july30.end).toBe(true);
  });
});

describe('resolveSgDateParam', () => {
  it('falls back to the SGT today when the param is absent', () => {
    expect(resolveSgDateParam(null, EARLY_MORNING_SGT)).toBe('2026-07-31');
    expect(resolveSgDateParam('', EARLY_MORNING_SGT)).toBe('2026-07-31');
  });

  it('passes a well-formed date-only string through verbatim', () => {
    expect(resolveSgDateParam('2026-03-09', EARLY_MORNING_SGT)).toBe('2026-03-09');
  });

  it('reduces a full timestamp to its SGT date', () => {
    expect(resolveSgDateParam('2026-07-30T17:00:00Z', EARLY_MORNING_SGT)).toBe('2026-07-31');
  });

  it('falls back to today on unparseable input', () => {
    expect(resolveSgDateParam('not-a-date', EARLY_MORNING_SGT)).toBe('2026-07-31');
  });
});

describe('display formatters', () => {
  it('render an instant in SGT, crossing midnight correctly', () => {
    expect(fmtSgDate(EARLY_MORNING_SGT)).toBe('31 Jul 2026');
    expect(fmtSgDateTime(EARLY_MORNING_SGT)).toBe('31 Jul, 01:00');
    expect(fmtSgTime(EARLY_MORNING_SGT)).toBe('01:00');
  });

  it('accept ISO strings as well as Date objects', () => {
    expect(fmtSgDate('2026-07-30T17:00:00Z')).toBe('31 Jul 2026');
    expect(fmtSgDateTime('2026-07-30T17:00:00Z')).toBe('31 Jul, 01:00');
  });

  it('return an empty string for missing or unparseable values', () => {
    for (const bad of [null, undefined, '', 'nonsense']) {
      expect(fmtSgDate(bad)).toBe('');
      expect(fmtSgDateTime(bad)).toBe('');
      expect(fmtSgTime(bad)).toBe('');
    }
  });
});

describe('date-only rendering', () => {
  it('renders a yyyy-MM-dd string as written, with no off-by-one', () => {
    expect(fmtIsoDate('2026-07-30')).toBe('30 Jul 2026');
    expect(fmtIsoDate('2026-01-01')).toBe('01 Jan 2026');
  });

  it('renders a long day label from a date-only string', () => {
    expect(fmtIsoDayLabel('2026-07-30')).toBe('Thursday, 30 July 2026');
  });

  it('passes through empty and malformed input rather than inventing a date', () => {
    expect(fmtIsoDate(null)).toBe('');
    expect(fmtIsoDate('')).toBe('');
    expect(fmtIsoDate('garbage')).toBe('garbage');
  });
});

describe('isIsoDateString', () => {
  it('accepts real calendar dates and rejects everything else', () => {
    expect(isIsoDateString('2026-07-30')).toBe(true);
    expect(isIsoDateString('2028-02-29')).toBe(true);
    expect(isIsoDateString('2026-02-30')).toBe(false);
    expect(isIsoDateString('2026-7-30')).toBe(false);
    expect(isIsoDateString('2026-07-30T00:00:00Z')).toBe(false);
    expect(isIsoDateString('')).toBe(false);
  });
});
