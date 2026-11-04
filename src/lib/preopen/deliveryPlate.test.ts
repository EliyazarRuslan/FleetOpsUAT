import { describe, expect, it } from 'vitest';
import { openRentalDeliveryPlate } from './deliveryPlate';

describe('openRentalDeliveryPlate — the own vehicle a Command Center job hands out', () => {
  it('OPEN_RENTAL → the job plate', () => {
    expect(openRentalDeliveryPlate('OPEN_RENTAL', { vehicleNumber: 'SBA1234A' })).toBe('SBA1234A');
  });

  it('OPEN_RENTAL with a replacement still hands out the job plate (never the replacement)', () => {
    expect(openRentalDeliveryPlate('OPEN_RENTAL', { vehicleNumber: 'SBA1234A', replacementVehicle: 'SBB2B' }))
      .toBe('SBA1234A');
  });

  it('RETURNS without a replacement reads as Open Rental → the job plate (trimmed, any case lane)', () => {
    expect(openRentalDeliveryPlate(' returns ', { vehicleNumber: '  SBA1234A ' })).toBe('SBA1234A');
  });

  it('RETURNS with a replacement reads as Close Rental → null (the replacement is not guarded, E6)', () => {
    expect(openRentalDeliveryPlate('RETURNS', { vehicleNumber: 'SBA1234A', replacementVehicle: 'SBB2B' })).toBeNull();
  });

  it.each(['CLOSE_RENTAL', 'SAFEKEEPING', '0930', 'BREAKDOWN', 'WAITLIST'])('%s → null', (slot) => {
    expect(openRentalDeliveryPlate(slot, { vehicleNumber: 'SBA1234A' })).toBeNull();
  });

  it('blank, missing or non-string plates → null', () => {
    expect(openRentalDeliveryPlate('OPEN_RENTAL', { vehicleNumber: '   ' })).toBeNull();
    expect(openRentalDeliveryPlate('OPEN_RENTAL', { vehicleNumber: 42 })).toBeNull();
    expect(openRentalDeliveryPlate('OPEN_RENTAL', {})).toBeNull();
    expect(openRentalDeliveryPlate(null, { vehicleNumber: 'SBA1234A' })).toBeNull();
    expect(openRentalDeliveryPlate(undefined, { vehicleNumber: 'SBA1234A' })).toBeNull();
  });
});
