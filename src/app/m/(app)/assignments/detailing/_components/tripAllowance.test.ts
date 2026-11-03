import { describe, expect, it } from 'vitest';
import { deriveTripAllowance } from './tripAllowance';

const base = { claim12: false, claim25: false, claim32: false, claim40: false, numberOfDetail: '1' };

describe('deriveTripAllowance', () => {
  it('defaults to $2 for a single detail with no claims', () => {
    expect(deriveTripAllowance(base)).toBe('2');
  });

  it('scales the default by number of details', () => {
    expect(deriveTripAllowance({ ...base, numberOfDetail: '3' })).toBe('6');
  });

  it('falls back to one detail when the count is blank or invalid', () => {
    expect(deriveTripAllowance({ ...base, numberOfDetail: '' })).toBe('2');
    expect(deriveTripAllowance({ ...base, numberOfDetail: '0' })).toBe('2');
    expect(deriveTripAllowance({ ...base, numberOfDetail: 'x' })).toBe('2');
  });

  it('pays a checked major-job claim flat — it REPLACES the per-detail base', () => {
    expect(deriveTripAllowance({ ...base, claim12: true })).toBe('12');
    expect(deriveTripAllowance({ ...base, claim25: true })).toBe('25');
    expect(deriveTripAllowance({ ...base, claim32: true })).toBe('32');
    expect(deriveTripAllowance({ ...base, claim40: true })).toBe('40');
    expect(deriveTripAllowance({ ...base, claim25: true, numberOfDetail: '4' })).toBe('25');
  });

  it('sums multiple checked claims (legacy records) without the detail total', () => {
    expect(deriveTripAllowance({ ...base, claim12: true, claim25: true, numberOfDetail: '5' })).toBe('37');
    expect(deriveTripAllowance({ ...base, claim12: true, claim25: true, claim40: true })).toBe('77');
  });

  it('returns to the default when claims are unchecked again', () => {
    expect(deriveTripAllowance({ ...base, claim12: false, numberOfDetail: '2' })).toBe('4');
  });
});
