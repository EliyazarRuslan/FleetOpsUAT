import { describe, expect, it } from 'vitest';
import { cleanFleetCell, mapFleetListingRow, mapFleetPlateRow } from './fleetLookupDto';

describe('cleanFleetCell', () => {
  it('trims whitespace and nulls blank or #N/A cells', () => {
    expect(cleanFleetCell('  SKA1234A  ')).toBe('SKA1234A');
    expect(cleanFleetCell('')).toBeNull();
    expect(cleanFleetCell('   ')).toBeNull();
    expect(cleanFleetCell('#N/A')).toBeNull();
    expect(cleanFleetCell(null)).toBeNull();
    expect(cleanFleetCell(undefined)).toBeNull();
  });
});

describe('mapFleetListingRow', () => {
  it('nulls the company when the fleet record shows IDLE', () => {
    const dto = mapFleetListingRow({
      vehicle_no: 'SKA1234A',
      model: 'HIACE',
      customer_name: 'IDLE',
      pic_contract: null,
      obu_number: '123',
      fuel_type: 'Diesel',
    });
    expect(dto.company).toBeNull();
  });
});

describe('mapFleetPlateRow', () => {
  it('maps the plate-only row into a summary with just plate + model', () => {
    const summary = mapFleetPlateRow({ vehicle_no: ' SKA1234A ', model: 'HIACE 3.0M' });
    expect(summary).toEqual({ vehicleNumber: 'SKA1234A', vehicleModel: 'HIACE 3.0M' });
    expect(Object.keys(summary).sort()).toEqual(['vehicleModel', 'vehicleNumber']);
  });

  it('nulls a blank or #N/A model rather than fabricating one', () => {
    expect(mapFleetPlateRow({ vehicle_no: 'SKA1234A', model: '#N/A' }).vehicleModel).toBeNull();
    expect(mapFleetPlateRow({ vehicle_no: 'SKA1234A', model: '' }).vehicleModel).toBeNull();
  });

  it('never produces a person or company key — the query never selects them', () => {
    const summary = mapFleetPlateRow({ vehicle_no: 'SKA1234A', model: 'HIACE' });
    expect(summary).not.toHaveProperty('company');
    expect(summary).not.toHaveProperty('customerName');
    expect(summary).not.toHaveProperty('obuNumber');
    expect(summary).not.toHaveProperty('fuelType');
  });
});
