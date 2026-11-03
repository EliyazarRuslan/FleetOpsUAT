import { describe, expect, it } from 'vitest';
import { isValidNric, maskNric, normalizeNric } from './nric';

describe('isValidNric', () => {
  it.each(['S1234567D', 'T1234567J', 'F1234567N', 'G1234567X', 'M1234567K', 's1234567d', ' S 1234567 D '])(
    'accepts %j (checksum letter matches)',
    (v) => expect(isValidNric(v)).toBe(true),
  );

  it.each(['S1234567A', 'T1234567D', 'F1234567X', 'G1234567N', 'M1234567N'])(
    'rejects %j (wrong checksum letter)',
    (v) => expect(isValidNric(v)).toBe(false),
  );

  it.each(['', 'S123456D', 'S12345678D', 'A1234567D', '1234567D', 'S1234567', 'SABCDEFGD', null, undefined, 42])(
    'rejects malformed %j',
    (v) => expect(isValidNric(v as string)).toBe(false),
  );
});

describe('normalizeNric', () => {
  it('uppercases and strips whitespace', () => {
    expect(normalizeNric(' s 1234567 d ')).toBe('S1234567D');
  });
});

describe('maskNric', () => {
  it('shows the prefix letter and last four only', () => {
    expect(maskNric('S1234567D')).toBe('S****567D');
    expect(maskNric(' t1234567j ')).toBe('T****567J');
  });

  it('never leaks a malformed value', () => {
    expect(maskNric('S12')).toBe('***');
    expect(maskNric('')).toBe('');
    expect(maskNric(null)).toBe('');
  });
});
