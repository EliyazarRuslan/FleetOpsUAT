import { describe, expect, it } from 'vitest';
import { maskNric } from './format';

describe('maskNric', () => {
  it('shows only the verified last four characters', () => {
    expect(maskNric({ last4: '123A' })).toBe('XXXXX123A');
    expect(maskNric({ last4: 'S0000123A' })).toBe('N/A');
  });

  it('trims and uppercases a passport reference', () => {
    expect(maskNric({ noNric: true, idNote: ' e1234567 ' })).toBe('Passport E1234567');
    expect(maskNric({ noNric: true, idNote: 'abcd12345678' })).toBe('Passport ABCD12345678');
  });

  it.each(['no id shown', 'A-5', ' ', '1234567890123'])('keeps note %s private', (idNote) => {
    expect(maskNric({ noNric: true, idNote })).toBe('N/A');
  });
});
