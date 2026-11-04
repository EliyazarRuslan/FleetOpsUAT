import { describe, expect, it } from 'vitest';
import { LEGAL_TREAD_MM } from './types';
import { ALL_WHEELS, ROAD_WHEELS, WHEEL_LABEL, parseDot, tyreAgeYears, tyreFlags } from './tyres';

const NOW = new Date('2026-11-04T08:00:00Z');
const SETTINGS = { now: NOW, maxAgeYears: 5, replaceMm: 3 };

describe('wheels', () => {
  it('lists the road wheels, then the spare, each with a label', () => {
    expect(ROAD_WHEELS).toEqual(['FL', 'FR', 'RL', 'RR']);
    expect(ALL_WHEELS).toEqual(['FL', 'FR', 'RL', 'RR', 'SP']);
    for (const wheel of ALL_WHEELS) expect(WHEEL_LABEL[wheel]).toMatch(/\S/);
    expect(WHEEL_LABEL.SP).toBe('Spare');
  });
});

describe('parseDot', () => {
  it('reads WWYY as an ISO week and a 20YY year', () => {
    expect(parseDot('2423')).toEqual({ week: 24, year: 2023 });
    expect(parseDot(' 0120 ', NOW)).toEqual({ week: 1, year: 2020 });
    expect(parseDot('5320')).toEqual({ week: 53, year: 2020 });
  });

  it('rejects malformed codes', () => {
    for (const bad of ['5423', '0023', '24A3', '242', '', '   ', '24233', '-123', '24.3']) {
      expect(parseDot(bad), bad).toBeNull();
    }
  });

  it('rejects a DOT in the future relative to now', () => {
    expect(parseDot('4526', NOW)).toEqual({ week: 45, year: 2026 });
    expect(parseDot('4626', NOW)).toBeNull();
    expect(parseDot('0127', NOW)).toBeNull();
  });
});

describe('tyreAgeYears', () => {
  it('measures from the Monday of the ISO week', () => {
    // ISO week 1 of 2020 starts Monday 2019-12-30.
    expect(tyreAgeYears({ week: 1, year: 2020 }, new Date('2026-01-10'))).toBeCloseTo(6.03, 1);
    expect(tyreAgeYears({ week: 1, year: 2020 }, new Date('2019-12-30T00:00:00Z'))).toBe(0);
  });
});

describe('tyreFlags', () => {
  it('flags age, legal tread and sidewall damage in a fixed order', () => {
    expect(tyreFlags({ dot: '0120', tread: '1.2', sidewall: 'DAMAGED' }, SETTINGS)).toEqual(['AGE', 'LEGAL', 'SIDEWALL']);
  });

  it('flags replace-soon between the legal minimum and the setting', () => {
    expect(tyreFlags({ dot: '2423', tread: '2.5', sidewall: 'OK' }, SETTINGS)).toEqual(['REPLACE_SOON']);
    expect(tyreFlags({ tread: String(LEGAL_TREAD_MM) }, SETTINGS)).toEqual(['REPLACE_SOON']);
    expect(tyreFlags({ tread: '1.59' }, SETTINGS)).toEqual(['LEGAL']);
  });

  it('treats a tread at the replace threshold as fine', () => {
    expect(tyreFlags({ dot: '2423', tread: '3', sidewall: 'OK' }, SETTINGS)).toEqual([]);
  });

  it('accepts a numeric tread value', () => {
    expect(tyreFlags({ tread: 2 }, SETTINGS)).toEqual(['REPLACE_SOON']);
  });

  it('honours the age and replace settings', () => {
    expect(tyreFlags({ dot: '0120', tread: '3.5' }, { now: NOW, maxAgeYears: 8, replaceMm: 4 })).toEqual(['REPLACE_SOON']);
  });

  it('raises no flag for blank, non-numeric or malformed values', () => {
    expect(tyreFlags({}, SETTINGS)).toEqual([]);
    expect(tyreFlags({ dot: '', tread: '', sidewall: '' }, SETTINGS)).toEqual([]);
    expect(tyreFlags({ dot: '   ', tread: '  ', sidewall: null }, SETTINGS)).toEqual([]);
    expect(tyreFlags({ dot: 'abcd', tread: 'abc', sidewall: 'OK' }, SETTINGS)).toEqual([]);
    expect(tyreFlags({ dot: null, tread: null }, SETTINGS)).toEqual([]);
    expect(tyreFlags({ dot: '0130', tread: 'Infinity' }, SETTINGS)).toEqual([]);
  });

  it('is age-flag free for a future DOT', () => {
    expect(tyreFlags({ dot: '0127' }, SETTINGS)).toEqual([]);
  });
});
