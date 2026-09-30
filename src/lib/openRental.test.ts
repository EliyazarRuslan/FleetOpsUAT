import { describe, it, expect } from 'vitest';
import {
  isOpenRentalDetailingJob,
  isCloseRentalScopePair,
  isOpenCloseRentalScopePair,
  isOpenRentalScopePair,
} from './openRental';

describe('isOpenCloseRentalScopePair', () => {
  it('matches every shape the planner types for the combined leg', () => {
    expect(isOpenCloseRentalScopePair({ scope: 'Open-Close Rental' })).toBe(true);
    expect(isOpenCloseRentalScopePair({ scope: 'open close rental' })).toBe(true);
    expect(isOpenCloseRentalScopePair({ workshop: 'OPEN/CLOSE JOB' })).toBe(true);
    expect(isOpenCloseRentalScopePair({ scope: 'Open Rental / Close Rental' })).toBe(true);
  });

  it('matches when the two halves are split across scope and workshop', () => {
    expect(
      isOpenCloseRentalScopePair({ scope: 'Open Rental', workshop: 'Close Rental' }),
    ).toBe(true);
    expect(
      isOpenCloseRentalScopePair({ scope: 'Close Rental', workshop: 'OPEN/CLOSE JOB' }),
    ).toBe(true);
  });

  it('does not match a plain single-leg open or close rental visit', () => {
    expect(isOpenCloseRentalScopePair({ scope: 'Open Rental', workshop: 'Wearnes' })).toBe(false);
    expect(isOpenCloseRentalScopePair({ scope: 'Close Rental', workshop: 'Wearnes' })).toBe(false);
    expect(isOpenCloseRentalScopePair({ scope: 'Servicing', workshop: 'Wearnes' })).toBe(false);
  });

  it('handles missing / null scope and workshop', () => {
    expect(isOpenCloseRentalScopePair({})).toBe(false);
    expect(isOpenCloseRentalScopePair({ scope: null, workshop: null })).toBe(false);
  });
});

describe('single-leg detectors vs the combined leg', () => {
  // Why consumers must branch on isOpenCloseRentalScopePair FIRST: the combined
  // text is a superstring of "close rental", so the close-leg check claims it.
  it('isCloseRentalScopePair also claims combined text', () => {
    expect(isCloseRentalScopePair({ scope: 'Open-Close Rental' })).toBe(true);
    expect(isOpenRentalScopePair({ scope: 'Open-Close Rental' })).toBe(false);
  });

  it('still classifies the plain legs on their own', () => {
    expect(isOpenRentalScopePair({ scope: 'Open Rental' })).toBe(true);
    expect(isCloseRentalScopePair({ scope: 'Open Rental' })).toBe(false);
    expect(isCloseRentalScopePair({ scope: 'Close Rental' })).toBe(true);
    expect(isOpenRentalScopePair({ scope: 'Close Rental' })).toBe(false);
  });
});

describe('isOpenRentalDetailingJob — split rental lanes (2026-09-30)', () => {
  it('treats Open and Close Rental lane rental jobs (and legacy RETURNS) as handoffs', () => {
    for (const timeSlot of ['OPEN_RENTAL', 'CLOSE_RENTAL', 'RETURNS']) {
      expect(isOpenRentalDetailingJob({ timeSlot, jobScope: 'Rental' })).toBe(true);
    }
  });
  it('never treats Safekeeping as a rental handoff', () => {
    expect(isOpenRentalDetailingJob({ timeSlot: 'SAFEKEEPING', jobScope: 'Rental' })).toBe(false);
  });
});
