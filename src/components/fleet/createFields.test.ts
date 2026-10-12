import { describe, expect, it } from 'vitest';
import { createPayload, missingCreateFields, type CreateFieldDef } from './createFields';

const FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle plate', required: true, type: 'lookup', lookup: 'plate' },
  { key: 'workshop', label: 'Workshop', required: true, type: 'lookup', lookup: 'workshop' },
  { key: 'mileage', label: 'Mileage', type: 'number', unit: 'km' },
  { key: 'when', label: 'Date of accident', type: 'datetime', toPayload: (v) => `x${v}` },
];

describe('missingCreateFields', () => {
  it('lists empty required fields by label', () => {
    expect(missingCreateFields(FIELDS, { workshop: 'DPS' })).toEqual(['Vehicle plate']);
  });
});

describe('createPayload', () => {
  it('omits blanks, casts numbers and applies toPayload', () => {
    expect(createPayload(FIELDS, { vehicleNo: ' SBA1 ', mileage: '120', when: '2026-07-13T09:30', workshop: '' })).toEqual({
      vehicleNo: 'SBA1',
      mileage: 120,
      when: 'x2026-07-13T09:30',
    });
  });

  it('mirrors one field into the other API keys it feeds', () => {
    const fields: CreateFieldDef[] = [{ key: 'vehicleType', label: 'Vehicle type', mirrorTo: ['typeOfVehicle'] }];
    expect(createPayload(fields, { vehicleType: 'PV' })).toEqual({ vehicleType: 'PV', typeOfVehicle: 'PV' });
    expect(createPayload(fields, { vehicleType: '' })).toEqual({});
  });
});
