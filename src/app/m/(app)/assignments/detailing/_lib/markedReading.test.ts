import { describe, expect, it } from 'vitest';
import { markedReading, type StageReading } from './markedReading';

const NOW = Date.parse('2026-11-23T06:00:00.000Z');
const STARTED = '2026-11-23T05:00:00.000Z';
const stage = (over: Partial<StageReading> = {}): StageReading => ({
  odometerKm: 147300, energy: 'FUEL', fuelEighths: 5, batteryPct: null, capturedAt: '2026-11-23T05:30:00.000Z', ...over,
});

describe('markedReading', () => {
  it('is the marking’s mileage and fuel, as a dashboard reading', () => {
    expect(markedReading(stage(), STARTED, NOW)).toEqual({ odometer: 147300, energy: 'FUEL', fuelEighths: 5, batteryPct: null });
    expect(markedReading(stage({ energy: 'EV', fuelEighths: null, batteryPct: 80 }), STARTED, NOW)).toEqual({
      odometer: 147300, energy: 'EV', fuelEighths: null, batteryPct: 80,
    });
  });

  it.each([
    ['no marking', null],
    ['no mileage', stage({ odometerKm: null })],
    ['a zero mileage', stage({ odometerKm: 0 })],
    ['no fuel or battery kind', stage({ energy: null })],
    ['no fuel level', stage({ fuelEighths: null })],
    ['no battery level on an EV', stage({ energy: 'EV', fuelEighths: 5, batteryPct: null })],
    ['no time on record', stage({ capturedAt: null })],
    ['an unreadable time', stage({ capturedAt: 'yesterday' })],
  ])('is nothing with %s', (_label, input) => {
    expect(markedReading(input, STARTED, NOW)).toBeNull();
  });

  it('does not take a marking from before this visit started (an earlier visit’s mileage)', () => {
    expect(markedReading(stage({ capturedAt: '2026-11-23T02:00:00.000Z' }), STARTED, NOW)).toBeNull();
    expect(markedReading(stage({ capturedAt: '2026-11-20T05:30:00.000Z' }), STARTED, NOW)).toBeNull();
  });

  it('allows for a phone clock a few minutes behind the server’s start time', () => {
    expect(markedReading(stage({ capturedAt: '2026-11-23T04:50:00.000Z' }), STARTED, NOW)).not.toBeNull();
    expect(markedReading(stage({ capturedAt: '2026-11-23T04:40:00.000Z' }), STARTED, NOW)).toBeNull();
  });

  it('with no start time known, takes a marking from the last 12 hours only', () => {
    expect(markedReading(stage({ capturedAt: '2026-11-22T19:00:00.000Z' }), null, NOW)).not.toBeNull();
    expect(markedReading(stage({ capturedAt: '2026-11-22T17:00:00.000Z' }), undefined, NOW)).toBeNull();
    expect(markedReading(stage({ capturedAt: '2026-11-22T19:00:00.000Z' }), 'not a time', NOW)).not.toBeNull();
  });
});
