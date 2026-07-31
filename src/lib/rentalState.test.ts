import { describe, it, expect } from 'vitest';
import { RENTAL_LANE_SLOT, RENTAL_STATE_LABEL, isRentalLane, rentalStateOf } from './rentalState';

describe('isRentalLane', () => {
  it('matches only the merged rental lane, case-insensitively', () => {
    expect(isRentalLane('RETURNS')).toBe(true);
    expect(isRentalLane(' returns ')).toBe(true);
    expect(isRentalLane('TEST_DRIVE')).toBe(false);
    expect(isRentalLane('0930')).toBe(false);
    expect(isRentalLane('WAITLIST')).toBe(false);
    expect(isRentalLane(null)).toBe(false);
    expect(isRentalLane(undefined)).toBe(false);
  });
});

describe('rentalStateOf', () => {
  it('is Open Rental while no replacement vehicle is on the job', () => {
    expect(rentalStateOf({ timeSlot: RENTAL_LANE_SLOT, replacementVehicle: null })).toBe('OPEN_RENTAL');
    expect(rentalStateOf({ timeSlot: RENTAL_LANE_SLOT, replacementVehicle: '' })).toBe('OPEN_RENTAL');
    // A blank-but-present plate is still "no replacement".
    expect(rentalStateOf({ timeSlot: RENTAL_LANE_SLOT, replacementVehicle: '   ' })).toBe('OPEN_RENTAL');
  });

  it('flips to Close Rental once a replacement vehicle is assigned', () => {
    expect(rentalStateOf({ timeSlot: RENTAL_LANE_SLOT, replacementVehicle: 'SBA1234X' })).toBe('CLOSE_RENTAL');
  });

  // The forward and reverse transitions the business asked for are just the
  // function evaluated before and after the plate changes — there is no stored
  // flag that could disagree with the plate.
  it('is symmetric: assigning then clearing returns to Open Rental', () => {
    const job = { timeSlot: RENTAL_LANE_SLOT, replacementVehicle: null as string | null };
    expect(rentalStateOf(job)).toBe('OPEN_RENTAL');
    expect(rentalStateOf({ ...job, replacementVehicle: 'SBA1234X' })).toBe('CLOSE_RENTAL');
    expect(rentalStateOf({ ...job, replacementVehicle: null })).toBe('OPEN_RENTAL');
  });

  it('returns null outside the rental lane, however the replacement looks', () => {
    for (const slot of ['0930', '1130', '1330', 'TEST_DRIVE', 'WAITLIST', 'BREAKDOWN', null, undefined]) {
      expect(rentalStateOf({ timeSlot: slot, replacementVehicle: 'SBA1234X' })).toBeNull();
      expect(rentalStateOf({ timeSlot: slot, replacementVehicle: null })).toBeNull();
    }
  });
});

describe('RENTAL_STATE_LABEL', () => {
  it('labels both states', () => {
    expect(RENTAL_STATE_LABEL.OPEN_RENTAL).toBe('Open Rental');
    expect(RENTAL_STATE_LABEL.CLOSE_RENTAL).toBe('Close Rental');
  });
});
