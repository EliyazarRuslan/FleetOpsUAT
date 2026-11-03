import { describe, expect, it } from 'vitest';
import { dispatchedJobPlates } from './dispatchPlates';

describe('dispatchedJobPlates — which plates a new Command Center job puts into service', () => {
  it('Open Rental: the job plate is the rental vehicle going to the customer', () => {
    expect(dispatchedJobPlates('OPEN_RENTAL', { vehicleNumber: 'SBA1A' })).toEqual(['SBA1A']);
  });

  it('merged Open / Close lane with no replacement reads as Open Rental', () => {
    expect(dispatchedJobPlates('RETURNS', { vehicleNumber: 'SBA1A' })).toEqual(['SBA1A']);
  });

  it('merged lane with a replacement reads as Close Rental: only the replacement goes out', () => {
    expect(dispatchedJobPlates('RETURNS', { vehicleNumber: 'SBA1A', replacementVehicle: 'SBB2B' })).toEqual(['SBB2B']);
  });

  it.each(['0930', 'BREAKDOWN', 'CLOSE_RENTAL', 'SAFEKEEPING', 'WAITLIST', 'RTR'])(
    '%s: the customer\'s own vehicle is coming in, not going out', (slot) => {
      expect(dispatchedJobPlates(slot, { vehicleNumber: 'SBA1A' })).toEqual([]);
    },
  );

  it('a replacement plate set on create is always dispatched', () => {
    expect(dispatchedJobPlates('0930', { vehicleNumber: 'SBA1A', replacementVehicle: ' sbb2b ' })).toEqual(['sbb2b']);
    expect(dispatchedJobPlates('OPEN_RENTAL', { vehicleNumber: 'SBA1A', replacementVehicle: 'SBB2B' })).toEqual(['SBB2B', 'SBA1A']);
  });

  it('ignores blanks and non-strings', () => {
    expect(dispatchedJobPlates('OPEN_RENTAL', { vehicleNumber: '  ', replacementVehicle: 42 })).toEqual([]);
    expect(dispatchedJobPlates(undefined, {})).toEqual([]);
  });
});
