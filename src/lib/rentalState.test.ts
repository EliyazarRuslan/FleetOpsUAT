import { describe, it, expect } from 'vitest';
import {
  RENTAL_GROUP_SLOTS,
  RENTAL_STATE_LABEL,
  isRentalLane,
  laneAfterReplacementChange,
  rentalLaneBuckets,
  rentalStateOf,
} from './rentalState';

describe('isRentalLane', () => {
  it('matches the three rental-section lanes and legacy RETURNS, case-insensitively', () => {
    for (const slot of ['OPEN_RENTAL', 'CLOSE_RENTAL', 'SAFEKEEPING', 'RETURNS', ' open_rental ']) {
      expect(isRentalLane(slot)).toBe(true);
    }
    for (const slot of ['TEST_DRIVE', '0930', 'WAITLIST', 'BREAKDOWN', null, undefined]) {
      expect(isRentalLane(slot)).toBe(false);
    }
  });
});

describe('rentalStateOf', () => {
  it('reads the state from the lane the user chose, whatever the plate', () => {
    expect(rentalStateOf({ timeSlot: 'OPEN_RENTAL', replacementVehicle: 'SBA1234X' })).toBe('OPEN_RENTAL');
    expect(rentalStateOf({ timeSlot: 'CLOSE_RENTAL', replacementVehicle: null })).toBe('CLOSE_RENTAL');
    expect(rentalStateOf({ timeSlot: 'SAFEKEEPING', replacementVehicle: 'SBA1234X' })).toBe('SAFEKEEPING');
  });

  it('derives a legacy RETURNS row from its replacement plate', () => {
    expect(rentalStateOf({ timeSlot: 'RETURNS', replacementVehicle: '  ' })).toBe('OPEN_RENTAL');
    expect(rentalStateOf({ timeSlot: 'RETURNS', replacementVehicle: 'SBA1234X' })).toBe('CLOSE_RENTAL');
  });

  it('is null outside the rental section', () => {
    expect(rentalStateOf({ timeSlot: '0930', replacementVehicle: 'SBA1234X' })).toBeNull();
    expect(rentalStateOf({ timeSlot: null })).toBeNull();
  });

  it('labels every state', () => {
    expect(RENTAL_STATE_LABEL).toEqual({ OPEN_RENTAL: 'Open Rental', CLOSE_RENTAL: 'Close Rental', SAFEKEEPING: 'Safekeeping' });
    expect(RENTAL_GROUP_SLOTS).toEqual(['OPEN_RENTAL', 'CLOSE_RENTAL', 'SAFEKEEPING']);
  });
});

describe('laneAfterReplacementChange', () => {
  it('moves Open Rental to Close Rental when a replacement is assigned', () => {
    expect(laneAfterReplacementChange('OPEN_RENTAL', true)).toBe('CLOSE_RENTAL');
    expect(laneAfterReplacementChange('RETURNS', true)).toBe('CLOSE_RENTAL');
  });
  it('moves Close Rental back to Open Rental when the replacement is removed', () => {
    expect(laneAfterReplacementChange('CLOSE_RENTAL', false)).toBe('OPEN_RENTAL');
    expect(laneAfterReplacementChange('RETURNS', false)).toBe('OPEN_RENTAL');
  });
  it('never moves Safekeeping, other lanes, or a job already in the target lane', () => {
    expect(laneAfterReplacementChange('SAFEKEEPING', true)).toBeNull();
    expect(laneAfterReplacementChange('SAFEKEEPING', false)).toBeNull();
    expect(laneAfterReplacementChange('CLOSE_RENTAL', true)).toBeNull();
    expect(laneAfterReplacementChange('OPEN_RENTAL', false)).toBeNull();
    expect(laneAfterReplacementChange('0930', true)).toBeNull();
  });
});

describe('rentalLaneBuckets', () => {
  it('folds legacy RETURNS rows into Open / Close by their plate', () => {
    const b = rentalLaneBuckets({
      OPEN_RENTAL: [{ id: 'o', replacementVehicle: null }],
      CLOSE_RENTAL: [{ id: 'c', replacementVehicle: 'X1' }],
      SAFEKEEPING: [{ id: 's', replacementVehicle: null }],
      RETURNS: [{ id: 'lo', replacementVehicle: '' }, { id: 'lc', replacementVehicle: 'X2' }],
      '0930': [{ id: 't', replacementVehicle: null }],
    });
    expect(b.OPEN_RENTAL.map((j) => j.id)).toEqual(['o', 'lo']);
    expect(b.CLOSE_RENTAL.map((j) => j.id)).toEqual(['c', 'lc']);
    expect(b.SAFEKEEPING.map((j) => j.id)).toEqual(['s']);
  });
  it('copes with missing buckets', () => {
    expect(rentalLaneBuckets({})).toEqual({ OPEN_RENTAL: [], CLOSE_RENTAL: [], SAFEKEEPING: [] });
  });
});
