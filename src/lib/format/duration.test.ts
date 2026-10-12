import { describe, expect, it } from 'vitest';
import { fmtDuration } from './duration';

describe('fmtDuration', () => {
  it('shows minutes under an hour', () => {
    expect(fmtDuration(0)).toBe('0m');
    expect(fmtDuration(45)).toBe('45m');
  });
  it('shows hours and minutes under a day, dropping a zero part', () => {
    expect(fmtDuration(60)).toBe('1h');
    expect(fmtDuration(75)).toBe('1h 15m');
    expect(fmtDuration(1439)).toBe('23h 59m');
  });
  it('shows days and hours from a day up, dropping a zero part', () => {
    expect(fmtDuration(1440)).toBe('1d');
    expect(fmtDuration(3 * 1440 + 6 * 60)).toBe('3d 6h');
    expect(fmtDuration(3 * 1440 + 6 * 60 + 59)).toBe('3d 6h');
    expect(fmtDuration(14 * 1440)).toBe('14d');
  });
  it('falls back for junk and negatives', () => {
    expect(fmtDuration(Number.NaN)).toBe('—');
    expect(fmtDuration(null)).toBe('—');
    expect(fmtDuration(-5)).toBe('—');
  });
});
