import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: {} }));

import { mapDetailingRow, VEHICLE_FLEET_JOIN, DETAILING_COLUMNS } from './detailingCard';

const baseRow = {
  id: 'j1', vehicle_number: 'SNN8731G', replacement_vehicle: 'SMC3685J',
  veh_obu_number: '123', veh_fuel_type: 'Petrol', job_date: '2026-09-28', workshop_scopes: null,
};

describe('detailingCard replacement fuel type', () => {
  it('normalises the replacement fleet fuel type like the primary one', () => {
    const card = mapDetailingRow({ ...baseRow, rpl_fuel_type: 'Diesel Hybrid' }, null, null);
    expect(card.fuelType).toBe('PETROL');
    expect(card.replacementFuelType).toBe('DIESEL_HYBRID');
  });
  it('is null when the replacement has no fleet row', () => {
    expect(mapDetailingRow({ ...baseRow, rpl_fuel_type: null }, null, null).replacementFuelType).toBeNull();
  });
  it('joins the fleet master for the replacement plate and selects its fuel type', () => {
    expect(VEHICLE_FLEET_JOIN).toContain('flr ON flr.vehicle_no = j.replacement_vehicle');
    expect(DETAILING_COLUMNS).toContain('flr.fuel_type AS rpl_fuel_type');
  });
});
