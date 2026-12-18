import { describe, expect, it } from 'vitest';
import { isSigningEligibleJob, signingLegs } from './eligibility';

const job = (o: { jobType?: string; jobScope?: string; timeSlot?: string } = {}) => o;

describe('isSigningEligibleJob', () => {
  it('accepts an Open Rental purpose', () => {
    expect(isSigningEligibleJob(job({ jobType: 'Open Rental' }), [])).toBe(true);
  });
  it('accepts a job with an Open-Close leg', () => {
    expect(isSigningEligibleJob(job({ jobType: 'Detailing' }), [{ scope: 'Open-Close Rental' }])).toBe(true);
  });
  it('refuses a collection-only Close Rental job', () => {
    expect(isSigningEligibleJob(job({ jobScope: 'Rental', timeSlot: 'CLOSE_RENTAL' }), [{ scope: 'Close Rental' }])).toBe(false);
  });
  it('refuses ordinary detailing', () => {
    expect(isSigningEligibleJob(job({ jobType: 'Detailing', jobScope: 'Polish' }), [{ scope: 'Polish' }])).toBe(false);
  });
});

describe('signingLegs', () => {
  it('keeps only handover legs', () => {
    expect(signingLegs([{ scope: 'Open Rental' }, { scope: 'Polish' }, { scope: 'Open/Close job' }]))
      .toEqual([{ scope: 'Open Rental' }, { scope: 'Open/Close job' }]);
  });
});
