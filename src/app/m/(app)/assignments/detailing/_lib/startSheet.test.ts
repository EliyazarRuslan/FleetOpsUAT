import { describe, it, expect } from 'vitest';
import { startSheetVehicleProps } from './startSheet';

const vehicles = {
  customer: { vehicleNumber: 'GBN2441A', fuelType: 'DIESEL', service: { last: 79858, lastDate: '2026-03-05', next: 89858 }, jobKm: 81000 },
  replacement: {
    vehicleNumber: 'GBR1001R',
    fuelType: 'ELECTRIC',
    card: { replacementLastServicingMileage: 38000, replacementLastServicingDate: '2026-01-10', replacementNextServicingMileage: 48000, replacementHandoverKm: null },
  },
};

describe('startSheetVehicleProps', () => {
  it('USER reads the customer vehicle with its service floor and previous-visit km', () => {
    expect(startSheetVehicleProps('USER', vehicles)).toMatchObject({
      eyebrow: 'Start visit · Customer vehicle', vehicleNumber: 'GBN2441A', energy: 'FUEL', floorKm: 79858, previousKm: 81000,
    });
  });

  it('REPLACEMENT reads the replacement with ITS service floor and energy kind', () => {
    expect(startSheetVehicleProps('REPLACEMENT', vehicles)).toMatchObject({
      eyebrow: 'Start visit · Replacement vehicle', vehicleNumber: 'GBR1001R', energy: 'EV', floorKm: 38000, nextServiceKm: 48000, previousKm: null,
    });
  });

  it('REPLACEMENT with no service record on the card has no floor', () => {
    const noCard = { ...vehicles, replacement: { ...vehicles.replacement, card: {} } };
    expect(startSheetVehicleProps('REPLACEMENT', noCard).floorKm).toBeNull();
  });
});
