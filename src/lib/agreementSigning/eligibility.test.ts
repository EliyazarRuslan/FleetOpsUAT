import { describe, expect, it } from 'vitest';
import { canSignAgreement, isSigningEligibleJob, signingLegs } from './eligibility';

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
  it('accepts the OPEN_RENTAL lane even when no purpose or leg names it', () => {
    expect(isSigningEligibleJob(job({ jobType: 'Detailing', jobScope: 'Rental delivery', timeSlot: 'OPEN_RENTAL' }), [])).toBe(true);
  });
  it('accepts the legacy RETURNS lane for a rental scope', () => {
    expect(isSigningEligibleJob(job({ jobScope: 'Rental', timeSlot: 'RETURNS' }), [])).toBe(true);
  });
  it('accepts a job with both an Open and a Close leg', () => {
    expect(isSigningEligibleJob(job({ jobScope: 'Rental' }), [{ scope: 'Open Rental' }, { scope: 'Close Rental' }])).toBe(true);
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

describe('canSignAgreement', () => {
  const rental = { jobType: 'Open Rental', status: 'IN_PROGRESS' };
  const leg = { scope: 'Open Rental' };
  it('keeps open signing legs scoped to the caller', () => {
    expect(canSignAgreement({}, [leg])).toBe(true);
    expect(canSignAgreement(rental, [leg], () => false)).toBe(false);
  });
  it('never falls back when all signing legs are completed or unsuccessful', () => {
    expect(canSignAgreement(rental, [{ ...leg, completed: true }, { ...leg, unsuccessful: true }])).toBe(false);
  });
  it('allows an open eligible job without signing legs', () => {
    expect(canSignAgreement(rental, [], () => false)).toBe(true);
    expect(canSignAgreement({ jobScope: 'Rental', timeSlot: 'RETURNS' }, [{ scope: 'Polish' }])).toBe(true);
  });
  it.each(['COMPLETED', 'READY_RETURN', ' cancelled ', 'FAILED'])('excludes %s without signing legs', status => {
    expect(canSignAgreement({ ...rental, status }, [])).toBe(false);
  });
  it.each(['COMPLETED', 'cancelled'])('a %s job never signs, even with an open signing leg', status => {
    expect(canSignAgreement({ ...rental, status }, [leg])).toBe(false);
  });
  it('refuses ordinary detailing without signing legs', () => {
    expect(canSignAgreement({ jobType: 'Detailing' }, [])).toBe(false);
  });
});
