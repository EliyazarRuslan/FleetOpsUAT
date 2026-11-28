import { describe, expect, it } from 'vitest';
import { cleanFleetCell, mapFleetListingRow, mapFleetPlateRow, modelOnlyLookup } from './fleetLookupDto';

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
      workshop: 'Esteem',
    });
    expect(dto.company).toBeNull();
  });

  it('carries the fleet workshop, nulling a blank or #N/A cell', () => {
    const row = { vehicle_no: 'SNL451C', model: 'BMW', customer_name: 'ACME', pic_contract: null, obu_number: null, fuel_type: null };
    expect(mapFleetListingRow({ ...row, workshop: ' Esteem ' }).workshop).toBe('Esteem');
    expect(mapFleetListingRow({ ...row, workshop: '#N/A' }).workshop).toBeNull();
    expect(mapFleetListingRow({ ...row, workshop: null }).workshop).toBeNull();
  });
});

describe('modelOnlyLookup', () => {
  it('knows only the plate and model — every fleet-only field is null', () => {
    expect(modelOnlyLookup(' SKR5600K ', 'BMW 330I')).toEqual({
      vehicleNumber: 'SKR5600K',
      vehicleModel: 'BMW 330I',
      company: null,
      customerName: null,
      obuNumber: null,
      fuelType: null,
      workshop: null,
    });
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
