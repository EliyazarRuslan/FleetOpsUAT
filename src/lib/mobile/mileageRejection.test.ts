import { describe, expect, it } from 'vitest';
import { mileageRejectionFrom, mileageRejectionFromText, mileageRejectionNotice } from './mileageRejection';

describe('mileageRejection', () => {
  it('reads the reading and floor off a MILEAGE_BELOW_SERVICE body', () => {
    const body = { success: false, error: 'x', code: 'MILEAGE_BELOW_SERVICE', currentMileage: 1200, floorKm: 5000 };
    expect(mileageRejectionFrom(body)).toEqual({ code: 'MILEAGE_BELOW_SERVICE', currentKm: 1200, floorKm: 5000 });
  });

  it('ignores any other error body, a non-object and malformed numbers', () => {
    expect(mileageRejectionFrom({ code: 'OTHER' })).toBeNull();
    expect(mileageRejectionFrom(null)).toBeNull();
    expect(mileageRejectionFrom('MILEAGE_BELOW_SERVICE')).toBeNull();
    expect(mileageRejectionFrom({ code: 'MILEAGE_BELOW_SERVICE', currentMileage: '12', floorKm: -1 })).toEqual({
      code: 'MILEAGE_BELOW_SERVICE',
      currentKm: null,
      floorKm: null,
    });
  });

  it('parses raw response text, and returns null for non-JSON', () => {
    expect(mileageRejectionFromText('{"code":"MILEAGE_BELOW_SERVICE","currentMileage":10,"floorKm":20}')?.floorKm).toBe(20);
    expect(mileageRejectionFromText('<html>')).toBeNull();
    expect(mileageRejectionFromText('')).toBeNull();
  });

  it('words the notice with both values', () => {
    expect(mileageRejectionNotice({ currentKm: 1200, floorKm: 45000 })).toBe(
      'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.',
    );
  });

  it('still reads cleanly when a value is missing', () => {
    expect(mileageRejectionNotice({ currentKm: 1200, floorKm: null })).toBe(
      'Current mileage 1,200 km is below the last service reading. Correct it and resubmit.',
    );
    expect(mileageRejectionNotice({ currentKm: null, floorKm: null })).toBe(
      'Current mileage is below the last service reading. Correct it and resubmit.',
    );
  });
});
