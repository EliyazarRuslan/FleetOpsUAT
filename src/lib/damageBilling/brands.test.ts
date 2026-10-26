import { describe, expect, it } from 'vitest';
import { priceTableForModel, priceTableForVehicle } from './brands';

describe('priceTableForModel', () => {
  it.each([
    ['MERCEDES-BENZ C180', 'CONTINENTAL', 'MERCEDES-BENZ'],
    ['Mercedes Sprinter', 'CONTINENTAL', 'MERCEDES-BENZ'],
    ['BMW 216i', 'CONTINENTAL', 'BMW'],
    ['VW Golf', 'CONTINENTAL', 'VOLKSWAGEN'],
    ['Volkswagen Caddy', 'CONTINENTAL', 'VOLKSWAGEN'],
    ['Audi A4', 'CONTINENTAL', 'AUDI'],
    ['Volvo XC40', 'CONTINENTAL', 'VOLVO'],
    ['Land Rover Defender', 'CONTINENTAL', 'LAND ROVER'],
    ['Range Rover Evoque', 'CONTINENTAL', 'LAND ROVER'],
    ['Alfa Romeo Giulia', 'CONTINENTAL', 'ALFA ROMEO'],
    ['Citroën Berlingo', 'CONTINENTAL', 'CITROEN'],
    ['Skoda Octavia', 'CONTINENTAL', 'SKODA'],
    ['MINI Cooper S', 'CONTINENTAL', 'MINI'],
    ['Polestar 2', 'CONTINENTAL', 'POLESTAR'],
    ['Peugeot 3008', 'CONTINENTAL', 'PEUGEOT'],
    ['Renault Kangoo', 'CONTINENTAL', 'RENAULT'],
    ['Toyota Corolla Altis', 'ASIAN', 'TOYOTA'],
    ['Hyundai Ioniq 5', 'ASIAN', 'HYUNDAI'],
    ['BYD Atto 3', 'ASIAN', 'BYD'],
    ['Nissan NV200', 'ASIAN', 'NISSAN'],
    ['Mitsubishi L300', 'ASIAN', 'MITSUBISHI'],
    ['Maxus eDeliver 3', 'ASIAN', 'MAXUS'],
    ['Honda Vezel', 'ASIAN', 'HONDA'],
    ['Kia Niro EV', 'ASIAN', 'KIA'],
    ['Isuzu NPR', 'ASIAN', 'ISUZU'],
  ])('%s → %s (%s)', (text, table, make) => {
    expect(priceTableForModel(text)).toEqual({ priceTable: table, make, recognised: true });
  });

  it('earliest make in the text wins over model words', () => {
    expect(priceTableForModel('Toyota Sienta 7 Seat').make).toBe('TOYOTA');
    expect(priceTableForModel('Suzuki Every Mini Van').priceTable).toBe('ASIAN');
  });
  it('does not match makes inside other words', () => {
    expect(priceTableForModel('SEATON 3000')).toEqual({ priceTable: 'ASIAN', make: null, recognised: false });
  });
  it.each([[''], ['   '], [null], [undefined], ['Tesla Model 3'], ['XYZ 123']])('unknown %s → ASIAN, unrecognised', (text) => {
    expect(priceTableForModel(text)).toEqual({ priceTable: 'ASIAN', make: null, recognised: false });
  });
});

// Price list heading "Japanese/Asian/Van/Lorry": vans and lorries always bill
// on the Asian table, whatever the make (user, 2026-10-26).
describe('priceTableForVehicle', () => {
  it.each([
    ['MERCEDES-BENZ SPRINTER 316', 'VAN'],
    ['VW Crafter', 'VAN'],
    ['IVECO DAILY', 'TRUCK_PICKUP'],
    ['Ford Ranger', 'TRUCK_PICKUP'],
  ] as const)('%s on a %s bills on the Asian table', (model, diagramType) => {
    const guess = priceTableForVehicle(model, diagramType);
    expect(guess.priceTable).toBe('ASIAN');
    expect(guess.vanOrLorry).toBe(true);
  });

  it('still reports the make it recognised', () => {
    expect(priceTableForVehicle('MERCEDES-BENZ SPRINTER', 'VAN')).toMatchObject({ make: 'MERCEDES-BENZ', recognised: true });
  });

  it.each([
    ['BMW 216i', 'CAR', 'CONTINENTAL'],
    ['Volvo XC60', 'SUV_MPV', 'CONTINENTAL'],
    ['Toyota Corolla', 'CAR', 'ASIAN'],
    ['MERCEDES-BENZ CITARO', 'GENERIC', 'CONTINENTAL'],
  ] as const)('%s on a %s follows the make (%s)', (model, diagramType, table) => {
    const guess = priceTableForVehicle(model, diagramType);
    expect(guess.priceTable).toBe(table);
    expect(guess.vanOrLorry).toBe(false);
  });
});
