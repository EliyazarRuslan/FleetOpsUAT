import { describe, expect, it } from 'vitest';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import { compareLines, parseOdometer, parsePct, readingsComplete, readingsFromPrefill, sourceLine, withEnergy } from './readingsModel';

const START = { checkpoint: 'START' as const, odometer: 41200, energy: 'FUEL' as const, fuelEighths: 6, batteryPct: null, capturedAt: '2026-10-21T01:12:00.000Z' };
const base: CompareResult = {
  newMarks: { minor: 0, major: 0 }, preExisting: 0, resolved: 0, carriedOver: 0,
  kmDriven: 312, odometerWentBackwards: false, fuelShortfallEighths: 2, evDropPct: null,
};

describe('readingsModel', () => {
  it('names the reading source in plain words (SGT time)', () => {
    expect(sourceLine({ kind: 'prefill', reading: START })).toBe('From your Start reading 09:12');
    expect(sourceLine({ kind: 'prefill', reading: { ...START, checkpoint: 'HANDOVER' } })).toBe('From the handover reading 09:12');
    expect(sourceLine({ kind: 'none' })).toBe('Enter now');
  });

  it('maps prefill, clears the other gauge on energy switch, knows when complete', () => {
    const r = readingsFromPrefill(START);
    expect(r).toEqual({ odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null });
    expect(readingsComplete(r)).toBe(true);
    const ev = withEnergy(r, 'EV');
    expect(ev).toMatchObject({ energy: 'EV', fuelEighths: null, batteryPct: null });
    expect(readingsComplete(ev)).toBe(false);
    expect(readingsComplete({ ...ev, batteryPct: 80 })).toBe(true);
  });

  it('parses keypad input', () => {
    expect(parseOdometer('41,200')).toBe(41200);
    expect(parseOdometer('')).toBeNull();
    expect(parseOdometer('99999999')).toBeNull();
    expect(parsePct('120')).toBe(100);
  });

  it('turns the comparison into toned lines', () => {
    expect(compareLines(base, 'FUEL')).toEqual([
      { key: 'km', label: 'Km driven', value: '312 km', tone: 'neutral' },
      { key: 'fuel', label: 'Fuel', value: '−2/8', tone: 'danger', detail: 'Less fuel than at check-out.' },
      { key: 'damage', label: 'New damage', value: 'None', tone: 'success' },
    ]);
    const back = compareLines({ ...base, kmDriven: null, odometerWentBackwards: true, newMarks: { major: 1, minor: 2 } }, 'FUEL');
    expect(back[0]).toMatchObject({ value: 'Check odometer', tone: 'danger' });
    expect(back.at(-1)).toMatchObject({ value: '1 Major · 2 Minor', tone: 'danger' });
    expect(compareLines({ ...base, fuelShortfallEighths: null, evDropPct: 12 }, 'EV')[1]).toMatchObject({ value: '−12%', tone: 'danger' });
  });
});
