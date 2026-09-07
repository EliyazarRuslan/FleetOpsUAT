import { describe, expect, it } from 'vitest';
import { cleanFleetCell, mapFleetListingRow, toFleetPlateSummary } from './fleetLookupDto';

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

describe('toFleetPlateSummary', () => {
  it('keeps only the plate and model — no person or company field', () => {
    const summary = toFleetPlateSummary({
      vehicleNumber: 'SKA1234A',
      vehicleModel: 'HIACE 3.0M',
      company: 'ACME PTE LTD',
      customerName: 'Jane Tan',
      obuNumber: '1002345678',
      fuelType: 'Petrol Hybrid',
    });
    expect(summary).toEqual({ vehicleNumber: 'SKA1234A', vehicleModel: 'HIACE 3.0M' });
    expect(Object.keys(summary).sort()).toEqual(['vehicleModel', 'vehicleNumber']);
  });

  it('never leaks a PII key even when the source is a null-heavy row', () => {
    const summary = toFleetPlateSummary({
      vehicleNumber: null,
      vehicleModel: null,
      company: 'ACME PTE LTD',
      customerName: 'Jane Tan',
      obuNumber: '1002345678',
      fuelType: 'Petrol Hybrid',
    });
    expect(summary).not.toHaveProperty('company');
    expect(summary).not.toHaveProperty('customerName');
    expect(summary).not.toHaveProperty('obuNumber');
    expect(summary).not.toHaveProperty('fuelType');
  });
});
