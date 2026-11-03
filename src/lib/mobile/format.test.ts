import { describe, expect, it } from 'vitest';
import { displayClockTime, normaliseClockTime } from './format';

describe('normaliseClockTime', () => {
  it('reads common time shapes as 24h HH:MM', () => {
    expect(normaliseClockTime('0930')).toBe('09:30');
    expect(normaliseClockTime('930')).toBe('09:30');
    expect(normaliseClockTime('9:30')).toBe('09:30');
    expect(normaliseClockTime('09:05')).toBe('09:05');
    expect(normaliseClockTime('09:30:00')).toBe('09:30');
    expect(normaliseClockTime('1330')).toBe('13:30');
    expect(normaliseClockTime('2:15 pm')).toBe('14:15');
    expect(normaliseClockTime('12:00 am')).toBe('00:00');
    expect(normaliseClockTime('12:30 PM')).toBe('12:30');
  });

  it('rejects unreadable or out-of-range values', () => {
    expect(normaliseClockTime('')).toBeNull();
    expect(normaliseClockTime(null)).toBeNull();
    expect(normaliseClockTime('AM')).toBeNull();
    expect(normaliseClockTime('25:00')).toBeNull();
    expect(normaliseClockTime('09:75')).toBeNull();
  });
});

describe('displayClockTime', () => {
  it('normalises readable times and keeps anything else as typed', () => {
    expect(displayClockTime(' 0930 ')).toBe('09:30');
    expect(displayClockTime('2:15 pm')).toBe('14:15');
    expect(displayClockTime('AM')).toBe('AM');
  });

  it('is null when empty', () => {
    expect(displayClockTime('')).toBeNull();
    expect(displayClockTime('   ')).toBeNull();
    expect(displayClockTime(undefined)).toBeNull();
  });
});
