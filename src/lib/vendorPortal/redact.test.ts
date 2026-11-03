import { describe, expect, it } from 'vitest';
import { redactContactInfo, redactNullable } from './redact';

describe('redactContactInfo', () => {
  it.each([
    ['mail ben@goldbell.com now', 'mail [hidden] now'],
    ['call 91234567', 'call [phone hidden]'],
    ['call 9123 4567', 'call [phone hidden]'],
    ['call +65 6123-4567', 'call [phone hidden]'],
    ['call +6581234567.', 'call [phone hidden].'],
    ['65 8123 4567', '[phone hidden]'],
  ])('%s', (input, out) => {
    expect(redactContactInfo(input)).toBe(out);
  });

  it.each([
    'Quote 12345678 too high', // starts with 1
    'Part no 512345678', // 9 digits
    'Total $1,000.00 for 2 items',
    'SGP1234A bumper',
  ])('leaves non-contact text alone: %s', (input) => {
    expect(redactContactInfo(input)).toBe(input);
  });
});

describe('redactNullable', () => {
  it('maps blank to null and trims', () => {
    expect(redactNullable(null)).toBeNull();
    expect(redactNullable('   ')).toBeNull();
    expect(redactNullable(' ok ')).toBe('ok');
  });
});
