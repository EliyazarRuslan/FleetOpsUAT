import { describe, expect, it } from 'vitest';
import { legacyDateTimeText, nowSgDateTimeInput, withUnit } from './dateValues';

describe('legacyDateTimeText', () => {
  it('renders a datetime-local value in the accident register text shape', () => {
    expect(legacyDateTimeText('2026-07-13T09:30')).toBe('13/07/2026 0930HRS');
  });
  it('returns empty for a blank or malformed value', () => {
    expect(legacyDateTimeText('')).toBe('');
    expect(legacyDateTimeText('13/07/2026')).toBe('');
  });
});

describe('nowSgDateTimeInput', () => {
  it('is Singapore wall time, minute precision', () => {
    // 2026-07-13 01:30Z = 09:30 SGT
    expect(nowSgDateTimeInput(new Date('2026-07-13T01:30:45Z'))).toBe('2026-07-13T09:30');
  });
});

describe('withUnit', () => {
  it('appends a unit in brackets', () => {
    expect(withUnit('Mileage', 'km')).toBe('Mileage (km)');
    expect(withUnit('Amount', undefined)).toBe('Amount');
  });
});
