import { describe, expect, it } from 'vitest';
import {
  VEHICLE_PLATE_MESSAGE,
  isValidVehiclePlate,
  normalizeVehiclePlate,
  parseVehiclePlate,
  vehiclePlateError,
} from './vehiclePlate';

describe('normalizeVehiclePlate', () => {
  it('trims, upper-cases and drops internal spaces and hyphens', () => {
    expect(normalizeVehiclePlate('  sba 1234 a ')).toBe('SBA1234A');
    expect(normalizeVehiclePlate('gbm-6834d')).toBe('GBM6834D');
  });
});

describe('isValidVehiclePlate', () => {
  it.each(['SBA1234A', 'PD2784Y', 'SH1234A', 'GBA1234X', 'YN1234X', 'E1A', 'S1', 'WXY1234', 'JHB1234A', 'FBA123'])(
    'accepts %s',
    (plate) => expect(isValidVehiclePlate(plate)).toBe(true),
  );

  it.each([
    '<SCRIPT>ALERT(0)</SCRIPT>',
    'JLKJLJSDLAFJSLKF',
    '',
    '1234',
    'SBAX1234A',
    'SBA12345A',
    'SBA1234AB',
    'SBA',
  ])('rejects %s', (plate) => expect(isValidVehiclePlate(plate)).toBe(false));
});

describe('vehiclePlateError', () => {
  it('returns null for a plate that normalises to a valid one', () => {
    expect(vehiclePlateError(' sba 1234 a')).toBeNull();
  });

  it('returns the shared message for junk', () => {
    expect(vehiclePlateError('<script>alert(0)</script>')).toBe(VEHICLE_PLATE_MESSAGE);
    expect(VEHICLE_PLATE_MESSAGE).toBe('Enter a valid vehicle plate, e.g. SBA1234A');
  });
});

describe('parseVehiclePlate', () => {
  it('returns the normalised plate when valid', () => {
    expect(parseVehiclePlate(' sba 1234-a ')).toBe('SBA1234A');
  });

  it.each([42, null, undefined, {}, 'JLKJLJSDLAFJSLKF'])('returns null for %j', (raw) => {
    expect(parseVehiclePlate(raw)).toBeNull();
  });
});
