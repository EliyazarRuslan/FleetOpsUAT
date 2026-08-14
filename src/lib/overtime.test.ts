import { describe, expect, it } from 'vitest';
import {
  calcOvertimeHours,
  clockToMinutes,
  formatOvertimeHours,
  hasCompleteOvertimePair,
  overtimePairIncomplete,
  toOvertimeColumns,
} from './overtime';

describe('clockToMinutes', () => {
  it('parses a valid 24-hour clock', () => {
    expect(clockToMinutes('00:00')).toBe(0);
    expect(clockToMinutes('17:30')).toBe(1050);
    expect(clockToMinutes('23:59')).toBe(1439);
  });

  it('tolerates surrounding whitespace', () => {
    expect(clockToMinutes(' 08:15 ')).toBe(495);
  });

  it('rejects anything that is not HH:mm', () => {
    for (const bad of ['', '7:30', '24:00', '17:60', '17.30', '1730', 'abc', '17:3']) {
      expect(clockToMinutes(bad)).toBeNull();
    }
  });
});

describe('calcOvertimeHours', () => {
  it('measures a same-evening span', () => {
    expect(calcOvertimeHours('17:30', '20:00')).toBe(2.5);
    expect(calcOvertimeHours('18:00', '18:30')).toBe(0.5);
  });

  it('wraps past midnight when the end is before the start', () => {
    expect(calcOvertimeHours('22:00', '01:15')).toBe(3.3);
    expect(calcOvertimeHours('17:30', '01:00')).toBe(7.5);
    expect(calcOvertimeHours('23:45', '00:15')).toBe(0.5);
  });

  it('treats an identical start and end as zero, not a full day', () => {
    expect(calcOvertimeHours('17:30', '17:30')).toBe(0);
  });

  it('rounds to one decimal', () => {
    // 20 minutes = 0.333… h
    expect(calcOvertimeHours('17:00', '17:20')).toBe(0.3);
    // 50 minutes = 0.833… h
    expect(calcOvertimeHours('17:00', '17:50')).toBe(0.8);
  });

  it('returns null unless both times are valid clocks', () => {
    expect(calcOvertimeHours('17:30', '')).toBeNull();
    expect(calcOvertimeHours('', '20:00')).toBeNull();
    expect(calcOvertimeHours('', '')).toBeNull();
    expect(calcOvertimeHours('17:30', '25:00')).toBeNull();
    expect(calcOvertimeHours('nonsense', '20:00')).toBeNull();
  });
});

describe('formatOvertimeHours', () => {
  it('always shows one decimal', () => {
    expect(formatOvertimeHours(2)).toBe('2.0');
    expect(formatOvertimeHours(3.3)).toBe('3.3');
    expect(formatOvertimeHours(0)).toBe('0.0');
  });

  it('renders an incomplete pair as blank', () => {
    expect(formatOvertimeHours(null)).toBe('');
  });
});

describe('overtimePairIncomplete', () => {
  it('accepts both-empty (no overtime claimed) and both-filled', () => {
    expect(overtimePairIncomplete('', '')).toBe(false);
    expect(overtimePairIncomplete('  ', '')).toBe(false);
    expect(overtimePairIncomplete('17:30', '20:00')).toBe(false);
  });

  it('flags exactly one half of the pair', () => {
    expect(overtimePairIncomplete('17:30', '')).toBe(true);
    expect(overtimePairIncomplete('', '20:00')).toBe(true);
  });
});

describe('hasCompleteOvertimePair', () => {
  it('mirrors overtimePairIncomplete over a payload object', () => {
    expect(hasCompleteOvertimePair({})).toBe(true);
    expect(hasCompleteOvertimePair({ overtimeStart: '17:30', overtimeEnd: '20:00' })).toBe(true);
    expect(hasCompleteOvertimePair({ overtimeStart: '17:30' })).toBe(false);
    expect(hasCompleteOvertimePair({ overtimeEnd: '20:00' })).toBe(false);
  });
});

describe('toOvertimeColumns', () => {
  it('returns null when nothing was declared', () => {
    expect(toOvertimeColumns({})).toBeNull();
    expect(toOvertimeColumns({ overtimeStart: '', overtimeEnd: '', overtimeReason: '  ' })).toBeNull();
  });

  it('derives the hours server-side from the pair', () => {
    expect(
      toOvertimeColumns({ overtimeStart: '17:30', overtimeEnd: '20:00', overtimeReason: 'Late workshop release' }),
    ).toEqual({
      overtimeStart: '17:30',
      overtimeEnd: '20:00',
      overtimeHours: 2.5,
      overtimeReason: 'Late workshop release',
    });
  });

  it('keeps a reason-only block, with null hours', () => {
    expect(toOvertimeColumns({ overtimeReason: 'Pending confirmation' })).toEqual({
      overtimeStart: null,
      overtimeEnd: null,
      overtimeHours: null,
      overtimeReason: 'Pending confirmation',
    });
  });
});
