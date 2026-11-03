import { describe, expect, it } from 'vitest';
import { contractDateKey, isContractExpired } from './contract';

describe('contractDateKey', () => {
  it('keeps a date-only string', () => {
    expect(contractDateKey('2026-10-01')).toBe('2026-10-01');
  });
  it('reads an instant in Singapore time (local-midnight DATE serialised as UTC)', () => {
    expect(contractDateKey('2026-09-30T16:00:00.000Z')).toBe('2026-10-01');
  });
  it('returns null for blanks and junk', () => {
    expect(contractDateKey(null)).toBeNull();
    expect(contractDateKey('')).toBeNull();
    expect(contractDateKey('not a date')).toBeNull();
  });
});

describe('isContractExpired', () => {
  const today = '2026-10-12';
  it('is expired when the end date is before today', () => {
    expect(isContractExpired('2026-10-11', today)).toBe(true);
  });
  it('is not expired on the end date itself or later', () => {
    expect(isContractExpired('2026-10-12', today)).toBe(false);
    expect(isContractExpired('2027-01-01', today)).toBe(false);
  });
  it('is not flagged without an end date', () => {
    expect(isContractExpired(null, today)).toBe(false);
  });
});
