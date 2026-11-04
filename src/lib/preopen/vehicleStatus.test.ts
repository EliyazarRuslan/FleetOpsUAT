import { describe, expect, it } from 'vitest';
import { canonicalAvailabilityStatus } from '@/lib/availabilityStatus';
import { PREOPEN_STATUS_CHOICES, suggestedPreopenStatus } from './vehicleStatus';

describe('suggestedPreopenStatus', () => {
  it('suggests Pending QC while the check is live and Available once it passed', () => {
    for (const s of ['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_FAILED'] as const) {
      expect(suggestedPreopenStatus(s)).toBe('Pending QC');
    }
    expect(suggestedPreopenStatus('QC_PASSED')).toBe('Available');
  });

  it('suggests nothing for a consumed or lapsed check', () => {
    expect(suggestedPreopenStatus('CONSUMED')).toBeNull();
    expect(suggestedPreopenStatus('LAPSED')).toBeNull();
  });

  it('offers only register statuses that already exist', () => {
    expect(PREOPEN_STATUS_CHOICES).toEqual(['Pending QC', 'Available']);
    for (const s of PREOPEN_STATUS_CHOICES) expect(canonicalAvailabilityStatus(s)).toBe(s);
  });
});
