import { describe, expect, it } from 'vitest';
import { priceTableForModel } from './brands';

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
