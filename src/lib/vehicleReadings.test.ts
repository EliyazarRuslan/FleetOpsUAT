import { describe, it, expect } from 'vitest';
import {
  energyFor,
  formatEnergy,
  isStalePhoto,
  readingInputSchema,
  FUEL_LABELS,
  fuelUsed,
  replacementUsage,
} from './vehicleReadings';

describe('energyFor', () => {
  it('uses battery for electric and the fuel gauge for everything else', () => {
    expect(energyFor('ELECTRIC')).toBe('EV');
    expect(energyFor('PETROL')).toBe('FUEL');
    expect(energyFor('PETROL_HYBRID')).toBe('FUEL');
    expect(energyFor(null)).toBe('FUEL');
  });
});

describe('readingInputSchema', () => {
  const base = { odometer: 81204, clientReadingId: 'rd_1', photoTakenAt: '2026-09-30T01:00:00.000Z' };
  it('accepts a fuel reading in eighths', () => {
    expect(readingInputSchema.safeParse({ ...base, energy: 'FUEL', fuelEighths: 4 }).success).toBe(true);
  });
  it('accepts an EV reading in percent', () => {
    expect(readingInputSchema.safeParse({ ...base, energy: 'EV', batteryPct: 82 }).success).toBe(true);
  });
  it('rejects a reading missing its energy value', () => {
    expect(readingInputSchema.safeParse({ ...base, energy: 'FUEL' }).success).toBe(false);
    expect(readingInputSchema.safeParse({ ...base, energy: 'EV', fuelEighths: 3 }).success).toBe(false);
  });
  it('rejects out-of-range values', () => {
    expect(readingInputSchema.safeParse({ ...base, energy: 'FUEL', fuelEighths: 9 }).success).toBe(false);
    expect(readingInputSchema.safeParse({ ...base, energy: 'EV', batteryPct: 101 }).success).toBe(false);
    expect(readingInputSchema.safeParse({ ...base, odometer: 0, energy: 'EV', batteryPct: 5 }).success).toBe(false);
    expect(readingInputSchema.safeParse({ ...base, clientReadingId: 'bad id!', energy: 'EV', batteryPct: 5 }).success).toBe(false);
  });
});

describe('formatEnergy', () => {
  it('reads like a gauge', () => {
    expect(FUEL_LABELS).toHaveLength(9);
    expect(formatEnergy({ energy: 'FUEL', fuelEighths: 0, batteryPct: null })).toBe('E');
    expect(formatEnergy({ energy: 'FUEL', fuelEighths: 4, batteryPct: null })).toBe('1/2');
    expect(formatEnergy({ energy: 'FUEL', fuelEighths: 8, batteryPct: null })).toBe('F');
    expect(formatEnergy({ energy: 'EV', fuelEighths: null, batteryPct: 82 })).toBe('82%');
  });
});

describe('isStalePhoto', () => {
  it('flags a photo taken more than 12 h before the check', () => {
    expect(isStalePhoto('2026-09-29T12:00:00Z', '2026-09-30T01:00:00Z')).toBe(true);
    expect(isStalePhoto('2026-09-30T00:30:00Z', '2026-09-30T01:00:00Z')).toBe(false);
    expect(isStalePhoto(null, '2026-09-30T01:00:00Z')).toBe(false);
  });
});

describe('fuelUsed', () => {
  it('reports the drop between handover and return in the same unit', () => {
    expect(fuelUsed({ energy: 'FUEL', fuelEighths: 8, batteryPct: null }, { energy: 'FUEL', fuelEighths: 5, batteryPct: null })).toBe('3/8 tank used');
    expect(fuelUsed({ energy: 'EV', fuelEighths: null, batteryPct: 90 }, { energy: 'EV', fuelEighths: null, batteryPct: 60 })).toBe('30% battery used');
    expect(fuelUsed({ energy: 'FUEL', fuelEighths: 4, batteryPct: null }, { energy: 'FUEL', fuelEighths: 6, batteryPct: null })).toBe('Topped up 1/4');
    expect(fuelUsed({ energy: 'FUEL', fuelEighths: 4, batteryPct: null }, { energy: 'EV', fuelEighths: null, batteryPct: 6 })).toBeNull();
  });
});

describe('replacementUsage', () => {
  const r = (checkpoint: 'HANDOVER' | 'RETURN', odometer: number, fuelEighths: number) => ({
    role: 'REPLACEMENT' as const, checkpoint, visitSeq: null, vehicleNo: 'GBJ5048D', odometer, energy: 'FUEL' as const,
    fuelEighths, batteryPct: null, photoTakenAt: null, photoUrl: null, capturedBy: null, capturedAt: '2026-09-30T01:00:00Z',
  });
  it('reports km driven and fuel used on the loan', () => {
    expect(replacementUsage([r('HANDOVER', 5012, 8), r('RETURN', 5190, 6)])).toEqual({ km: 178, energy: '1/4 tank used' });
  });
  it('is null until the replacement is back', () => {
    expect(replacementUsage([r('HANDOVER', 5012, 8)])).toBeNull();
  });
});
