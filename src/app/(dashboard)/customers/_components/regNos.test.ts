import { describe, expect, it } from 'vitest';
import { regNoListLabel, splitRegNos } from './regNos';

describe('splitRegNos', () => {
  it('returns an empty summary for blank input', () => {
    expect(splitRegNos(null)).toEqual({ first: '', extra: 0, all: [] });
    expect(splitRegNos(' , ')).toEqual({ first: '', extra: 0, all: [] });
  });

  it('trims, drops blanks and duplicates, keeps order', () => {
    expect(splitRegNos('SBA1A, SBB2B,,SBA1A , SBC3C')).toEqual({
      first: 'SBA1A',
      extra: 2,
      all: ['SBA1A', 'SBB2B', 'SBC3C'],
    });
  });
});

describe('regNoListLabel', () => {
  it('lists every plate', () => {
    expect(regNoListLabel(splitRegNos(''))).toBe('No registration numbers');
    expect(regNoListLabel(splitRegNos('SBA1A'))).toBe('Registration number: SBA1A');
    expect(regNoListLabel(splitRegNos('SBA1A, SBB2B'))).toBe('2 registration numbers: SBA1A, SBB2B');
  });
});
