import { describe, expect, it } from 'vitest';
import { emptyJobType, jobTypePayload } from './JobTypeFields';

describe('jobTypePayload', () => {
  it('sends nothing when no job type is chosen', () => {
    expect(jobTypePayload({ ...emptyJobType, driverName: 'Ali' })).toEqual({});
  });
  it('sends only the chosen type’s filled fields', () => {
    expect(jobTypePayload({ ...emptyJobType, jobType: 'IN_HOUSE', driverName: ' Ali ', sourceName: 'ABC' }))
      .toEqual({ jobType: 'IN_HOUSE', driverName: 'Ali' });
    expect(jobTypePayload({ ...emptyJobType, jobType: 'OUTSOURCE', driverName: 'Ali', vehicleName: 'SBA1', sourceName: 'ABC', vehicleType: 'Sedan' }))
      .toEqual({ jobType: 'OUTSOURCE', sourceName: 'ABC', vehicleType: 'Sedan' });
  });
  it('no longer sends Chauffeur-Only Service', () => {
    expect(jobTypePayload({ ...emptyJobType, jobType: 'IN_HOUSE', driverName: 'Ali' })).not.toHaveProperty('chauffeurOnly');
  });
});
