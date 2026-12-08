import { describe, expect, it } from 'vitest';
import { isReturnOnlyJob } from './returnOnly';

const visit = (scope: string, unsuccessful = false) => ({ scope, unsuccessful });

describe('isReturnOnlyJob — the job only brings a vehicle back', () => {
  it('every visit is Returning of Vehicle (SNR995T: one seq-2 return visit)', () => {
    expect(isReturnOnlyJob({ jobScope: 'Returning of Vehicle', visits: [visit('Returning of Vehicle')] })).toBe(true);
  });

  it('matches the scope trimmed and in any case', () => {
    expect(isReturnOnlyJob({ jobScope: null, visits: [visit('  returning of vehicle ')] })).toBe(true);
  });

  it('not when a visit collects the vehicle first (RTR added the return leg)', () => {
    expect(isReturnOnlyJob({ jobScope: 'Servicing', visits: [visit('Servicing'), visit('Returning of Vehicle')] })).toBe(false);
  });

  it('a failed visit does not count', () => {
    expect(isReturnOnlyJob({ jobScope: 'Servicing', visits: [visit('Servicing', true), visit('Returning of Vehicle')] })).toBe(true);
  });

  it('no visits (or only failed ones): the job’s own scope decides', () => {
    expect(isReturnOnlyJob({ jobScope: 'Returning of Vehicle', visits: [] })).toBe(true);
    expect(isReturnOnlyJob({ jobScope: 'Returning of Vehicle', visits: [visit('Returning of Vehicle', true)] })).toBe(true);
    expect(isReturnOnlyJob({ jobScope: 'Servicing', visits: [] })).toBe(false);
    expect(isReturnOnlyJob({ jobScope: null, visits: [] })).toBe(false);
  });

  it('a visit with a blank scope is not a return', () => {
    expect(isReturnOnlyJob({ jobScope: 'Returning of Vehicle', visits: [visit(''), visit('Returning of Vehicle')] })).toBe(false);
  });
});
