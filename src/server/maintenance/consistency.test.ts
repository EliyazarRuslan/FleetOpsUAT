import { describe, it, expect } from 'vitest';
import { assertMileageChronology, assertRetry } from './consistency';
const readings = [
  { km: 100, date: '2026-01-01', source: 'test' },
  { km: 200, date: '2026-03-01', source: 'test' },
];
describe('odometer chronology', () => {
  it('accepts a reading between dated neighbours', () =>
    expect(() => assertMileageChronology(readings, '2026-02-01', 150)).not.toThrow());
  it('rejects a decrease below an older reading', () =>
    expect(() => assertMileageChronology(readings, '2026-02-01', 90)).toThrow(/below/));
  it('rejects a backdated reading above a later reading', () =>
    expect(() => assertMileageChronology(readings, '2026-02-01', 210)).toThrow(/exceed/));
  it('rejects decrease on the same day', () =>
    expect(() => assertMileageChronology(readings, '2026-03-01', 199)).toThrow(/below/));
  it('accepts unchanged odometer', () =>
    expect(() => assertMileageChronology(readings, '2026-03-01', 200)).not.toThrow());
});
describe('request identity', () => {
  const existing = { actorId: 1, vehicleId: 'vehicle', hash: 'hash' };
  it('allows the exact retry', () =>
    expect(() => assertRetry(existing, 1, 'vehicle', 'hash')).not.toThrow());
  it.each([
    [2, 'vehicle', 'hash'],
    [1, 'other', 'hash'],
    [1, 'vehicle', 'changed'],
  ] as const)('rejects mismatched request identity %s %s %s', (actor, vehicle, hash) =>
    expect(() => assertRetry(existing, actor, vehicle, hash)).toThrow(/different operation/)
  );
});
