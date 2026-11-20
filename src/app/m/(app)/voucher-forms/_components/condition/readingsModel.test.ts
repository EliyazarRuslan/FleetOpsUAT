import { describe, expect, it } from 'vitest';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import { SURCHARGE_NOTICE, compareLines, parseOdometer, parsePct, readingsComplete, readingsFromPrefill, sourceLine, withEnergy } from './readingsModel';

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
    expect(sourceLine({ kind: 'last', capturedAt: '2026-11-12T02:00:00.000Z' })).toBe('Last recorded 12 Nov 2026 — check the dashboard');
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
      { key: 'fuel', label: 'Fuel', value: '−2/8', tone: 'danger', detail: 'Less fuel than at check-out. $25 + GST surcharge plus top-up applies.' },
      { key: 'damage', label: 'New damage', value: 'None', tone: 'success' },
    ]);
    const back = compareLines({ ...base, kmDriven: null, odometerWentBackwards: true, newMarks: { major: 1, minor: 2 } }, 'FUEL');
    expect(back[0]).toMatchObject({ value: 'Check odometer', tone: 'danger' });
    expect(back.at(-1)).toMatchObject({ value: '1 Major · 2 Minor', tone: 'danger' });
    expect(compareLines({ ...base, fuelShortfallEighths: null, evDropPct: 12 }, 'EV')[1]).toMatchObject({ value: '−12%', tone: 'danger' });
  });

  it('ends the fuel-lower and EV-under-80% notices with the surcharge sentence', () => {
    expect(SURCHARGE_NOTICE).toBe('$25 + GST surcharge plus top-up applies.');
    const fuel = compareLines(base, 'FUEL').find((l) => l.key === 'fuel');
    expect(fuel?.detail).toBe('Less fuel than at check-out. $25 + GST surcharge plus top-up applies.');
    const ev = { ...base, fuelShortfallEighths: null, evDropPct: 12 };
    expect(compareLines(ev, 'EV', 79).find((l) => l.key === 'ev')?.detail).toBe('Battery below 80%. $25 + GST surcharge plus top-up applies.');
    expect(compareLines(ev, 'EV', 80).find((l) => l.key === 'ev')?.detail).toBeUndefined();
    expect(compareLines({ ...base, fuelShortfallEighths: 0 }, 'FUEL').find((l) => l.key === 'fuel')?.detail).toBeUndefined();
  });

  describe('EV under-80% notice depends on the recorded percentage, not the baseline', () => {
    const noDrop = { ...base, fuelShortfallEighths: null, evDropPct: null };
    const notices = (lines: ReturnType<typeof compareLines>) => lines.filter((l) => l.detail?.endsWith(SURCHARGE_NOTICE));
    it('40% with no baseline drop → notice present', () => {
      const lines = compareLines(noDrop, 'EV', 40);
      expect(notices(lines)).toHaveLength(1);
      expect(lines.find((l) => l.key === 'ev')).toMatchObject({ label: 'Battery', value: '40%' });
    });
    it('85% with no baseline drop → no notice', () => expect(notices(compareLines(noDrop, 'EV', 85))).toHaveLength(0));
    it('79% with a 12% drop → exactly one notice', () => expect(notices(compareLines({ ...noDrop, evDropPct: 12 }, 'EV', 79))).toHaveLength(1));
    it('fuel vehicle with a batteryPct → no EV notice', () => expect(compareLines(base, 'FUEL', 40).filter((l) => l.key === 'ev')).toHaveLength(0));
    it('batteryPct null → no notice', () => expect(notices(compareLines(noDrop, 'EV', null))).toHaveLength(0));
  });

  describe('EV notice follows the billing rule: target 80%, or the hand-out % when it was below 80', () => {
    // given = returned + drop (the baseline reading); drop null = a check-out baseline exists but its
    // battery is unknown or it was recorded as fuel. compareLines only runs when a baseline exists
    // (no baseline → no panel, pinned in VehicleConditionCard.test).
    const at = (given: number | null, returned: number | null) =>
      compareLines({ ...base, fuelShortfallEighths: null, evDropPct: given === null || returned === null ? null : given - returned }, 'EV', returned);
    const notices = (lines: ReturnType<typeof compareLines>) => lines.filter((l) => l.detail?.includes(SURCHARGE_NOTICE));

    it.each([
      [95, 60, 80],
      [95, 79, 80],
      [70, 65, 70],
      [null, 60, 80],
    ] as const)('given %s / returned %s → exactly one notice naming target %s', (given, returned, target) => {
      const lines = notices(at(given, returned));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ key: 'ev', detail: `Battery below ${target}%. $25 + GST surcharge plus top-up applies.` });
    });

    it.each([
      [95, 85],
      [95, 80],
      [70, 70],
      [70, 75],
      [null, 80],
      [95, null],
    ] as const)('given %s / returned %s → no surcharge notice', (given, returned) => {
      expect(notices(at(given, returned))).toHaveLength(0);
    });

    it('a drop that is not billable keeps the informational value without a surcharge', () => {
      expect(at(95, 85).find((l) => l.key === 'ev')).toEqual({ key: 'ev', label: 'Battery', value: '−10%', tone: 'danger' });
    });

    it('fuel vehicle with a low battery reading → no EV line', () => {
      expect(compareLines({ ...base, evDropPct: 30 }, 'FUEL', 40).filter((l) => l.key === 'ev')).toHaveLength(0);
    });
  });
});
