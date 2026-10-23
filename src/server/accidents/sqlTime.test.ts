import { describe, expect, it } from 'vitest';
import { sgWallSql, sgWallTime } from './sqlTime';

describe('sgWallTime — instants written as Singapore wall time, whatever the process TZ', () => {
  it('formats the instant in Asia/Singapore (fixed +08:00) for CONVERT(DATETIME2, …, 126)', () => {
    expect(sgWallTime(new Date('2026-10-22T00:15:00Z'))).toBe('2026-10-22T08:15:00.000');
    expect(sgWallTime(new Date('2026-12-31T20:00:00.5Z'))).toBe('2027-01-01T04:00:00.500');
    expect(sgWallTime(new Date('2026-10-22T08:15:00+08:00'))).toBe('2026-10-22T08:15:00.000');
  });

  it('pairs with a CONVERT fragment for the parameter', () => {
    expect(sgWallSql('accident_at')).toBe('CONVERT(DATETIME2, @accident_at, 126)');
  });
});
