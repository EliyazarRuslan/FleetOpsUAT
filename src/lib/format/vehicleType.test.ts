import { describe, expect, it } from 'vitest';
import { groupVehicleTypes, normalizeVehicleType, UNKNOWN_TYPE } from './vehicleType';

describe('normalizeVehicleType', () => {
  it.each(['#N/A', 'N/A', '', '  ', 'na', 'Unknown', '#REF!'])('folds placeholder %j into Unknown', (v) => {
    expect(normalizeVehicleType(v)).toBe(UNKNOWN_TYPE);
  });

  it('folds null and undefined into Unknown', () => {
    expect(normalizeVehicleType(null)).toBe(UNKNOWN_TYPE);
    expect(normalizeVehicleType(undefined)).toBe(UNKNOWN_TYPE);
  });

  it('folds a username-looking value into Unknown', () => {
    expect(normalizeVehicleType('JACKSONTAYJK')).toBe(UNKNOWN_TYPE);
  });

  it('keeps real single-word and multi-word types', () => {
    expect(normalizeVehicleType('LORRY')).toBe('LORRY');
    expect(normalizeVehicleType('MOTORCYCLE')).toBe('MOTORCYCLE');
    expect(normalizeVehicleType('PASSENGER CAR')).toBe('PASSENGER CAR');
    expect(normalizeVehicleType('  Small   Sedan ')).toBe('Small Sedan');
  });

  it('keeps an 8+ letter word that appears inside another observed type', () => {
    expect(normalizeVehicleType('ARTICULATED', new Set(['ARTICULATED', 'LORRY']))).toBe('ARTICULATED');
  });
});

describe('groupVehicleTypes', () => {
  it('merges placeholders, usernames and case duplicates; Unknown goes last', () => {
    const out = groupVehicleTypes([
      { type: 'VAN', count: 40 },
      { type: '#N/A', count: 5 },
      { type: 'van', count: 2 },
      { type: 'JACKSONTAYJK', count: 1 },
      { type: null, count: 3 },
      { type: 'PASSENGER CAR', count: 50 },
      { type: 'N/A', count: 0 },
    ]);
    expect(out).toEqual([
      { label: 'PASSENGER CAR', count: 50 },
      { label: 'VAN', count: 42 },
      { label: UNKNOWN_TYPE, count: 9 },
    ]);
  });

  it('returns an empty list for missing or all-zero input', () => {
    expect(groupVehicleTypes(undefined)).toEqual([]);
    expect(groupVehicleTypes([{ type: 'VAN', count: 0 }])).toEqual([]);
  });
});
