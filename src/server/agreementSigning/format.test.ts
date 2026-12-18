import { describe, expect, it } from 'vitest';
import { formatSigningTime, maskNric } from './format';

describe('maskNric', () => {
  it('shows only the verified last four characters', () => {
    expect(maskNric({ last4: '123A' })).toBe('XXXXX123A');
    expect(maskNric({ last4: 'S0000123A' })).toBe('N/A');
  });

  it('masks a passport reference to its last four characters (spec D12: Passport XXXX1234)', () => {
    expect(maskNric({ noNric: true, idNote: 'E1234567' })).toBe('Passport XXXX4567');
    expect(maskNric({ noNric: true, idNote: '1234' })).toBe('Passport XXXX1234');
    expect(maskNric({ noNric: true, idNote: ' e123456a ' })).toBe('Passport XXXX456A');
    expect(maskNric({ noNric: true, idNote: 'abcd12345678' })).toBe('Passport XXXX5678');
    expect(maskNric({ noNric: true, idNote: '12' })).toBe('Passport XXXX12');
  });

  it.each(['FORGOT', 'no id shown', 'A-5', ' ', '1234567890123'])('keeps note %s private', (idNote) => {
    expect(maskNric({ noNric: true, idNote })).toBe('N/A');
  });
});

describe('formatSigningTime', () => {
  it.each([
    ['2026-01-01T00:05Z', '01 Jan 2026 08:05'],
    ['2026-01-05T04:00Z', '05 Jan 2026 12:00'],
    ['2026-01-05T16:00Z', '06 Jan 2026 00:00'],
    ['2026-12-31T16:07Z', '01 Jan 2027 00:07'],
  ])('formats %s in Singapore', (iso, expected) => {
    expect(formatSigningTime(new Date(iso))).toBe(expected);
  });

  it('rejects an invalid date', () => {
    expect(() => formatSigningTime(new Date(NaN))).toThrow(RangeError);
  });
});
