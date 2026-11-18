import { describe, expect, it } from 'vitest';
import { baselineSide, buildPayload, marksFromBaseline, startState, type ConditionsSection, type PrefillSection } from './conditionApi';
import { computeGate, gpsPayload, walkaroundGateOf } from './gateModel';
import { mark, uuid } from './conditionTestUtils';

const START = { checkpoint: 'START' as const, odometer: 41200, energy: 'FUEL' as const, fuelEighths: 6, batteryPct: null, capturedAt: '2026-10-21T01:12:00.000Z' };

describe('conditionApi', () => {
  const baseline = { id: uuid(70), role: 'CHECK_OUT' as const, diagramType: 'CAR' as const, odometerKm: 41000, energy: 'FUEL' as const, fuelEighths: 8, batteryPct: null, lockedAt: 'x',
    marks: [mark(71, { status: 'NEW' }), mark(72, { status: 'RESOLVED' })] };
  const section = (over: Partial<ConditionsSection> = {}): ConditionsSection => ({ sectionKey: 'close', role: 'CHECK_IN', locked: false, condition: null, baseline, ...over });
  const prefill: PrefillSection = { sectionKey: 'close', role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB4821K', vehicleModel: 'Altis', diagramType: 'CAR', readings: START };
  let n = 100;
  const newId = () => uuid(n++);

  it('a fresh CHECK_IN starts with the baseline marks still on the car, and the prefill readings', () => {
    const s = startState(section(), prefill, null, newId);
    expect(s.marks).toHaveLength(1);
    expect(s.marks[0]).toMatchObject({ status: 'PRE_EXISTING', fromBaseline: true, baselineMarkId: uuid(71) });
    expect(s.source.kind).toBe('prefill');
    expect(marksFromBaseline(baseline, newId)[0].id).not.toBe(uuid(71));
  });

  it('a saved condition wins over prefill; a phone draft wins over the server', () => {
    const condition = { id: uuid(1), diagramType: 'CAR' as const, vehicleNumber: 'SNB4821K', odometerKm: 50, energy: 'EV' as const, fuelEighths: null, batteryPct: 40, remarks: '', capturedAt: null, lockedAt: null,
      marks: [mark(2, { baselineMarkId: uuid(71), status: 'PRE_EXISTING' })], photos: [{ id: uuid(3), markId: uuid(2), kind: 'MARK', url: '/uploads/a.jpg' }] };
    const s = startState(section({ condition }), prefill, null, newId);
    expect(s).toMatchObject({ readings: { odometerKm: 50, energy: 'EV', batteryPct: 40 }, source: { kind: 'saved' } });
    expect(s.marks[0].fromBaseline).toBe(true);
    expect(s.photos[0]).toMatchObject({ state: 'uploaded', markId: uuid(2) });
    const draft = { payload: buildPayload({ id: uuid(1), readings: { odometerKm: 60, energy: 'FUEL', fuelEighths: 3, batteryPct: null }, marks: [], gps: { status: 'DENIED' }, capturedAt: 'now' }), savedAt: 1 };
    expect(startState(section({ condition }), prefill, draft, newId).readings.odometerKm).toBe(60);
  });

  it('no job reading: a check-out starts on the vehicle’s last recorded odometer, fuel still to enter', () => {
    const last = { odometerKm: 41200, capturedAt: '2026-11-12T02:00:00.000Z' };
    const s = startState(null, { ...prefill, sectionKey: 'open', role: 'CHECK_OUT', readings: null, lastOdometer: last }, null, newId);
    expect(s.readings).toEqual({ odometerKm: 41200, energy: null, fuelEighths: null, batteryPct: null });
    expect(s.source).toEqual({ kind: 'last', capturedAt: last.capturedAt });
    // The job's own reading still wins.
    expect(startState(null, { ...prefill, lastOdometer: last }, null, newId).source.kind).toBe('prefill');
  });

  it('a condition saved with no odometer still takes the known reading; the CCR’s own fuel answer stays', () => {
    const blank = { id: uuid(1), diagramType: 'CAR' as const, vehicleNumber: 'SNB4821K', odometerKm: null, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, remarks: '', capturedAt: null, lockedAt: null, marks: [], photos: [] };
    const last = { odometerKm: 41500, capturedAt: '2026-11-12T02:00:00.000Z' };
    const fromJob = startState(section({ condition: blank }), prefill, null, newId);
    expect(fromJob.readings).toEqual({ odometerKm: 41200, energy: 'FUEL', fuelEighths: 4, batteryPct: null });
    expect(fromJob.source).toEqual({ kind: 'prefill', reading: START });
    const fromLast = startState(section({ condition: blank }), { ...prefill, readings: null, lastOdometer: last }, null, newId);
    expect(fromLast.readings.odometerKm).toBe(41500);
    expect(fromLast.source).toEqual({ kind: 'last', capturedAt: last.capturedAt });
    // Nothing saved for energy either: the job reading fills that too.
    const bare = startState(section({ condition: { ...blank, energy: null, fuelEighths: null } }), prefill, null, newId);
    expect(bare.readings).toEqual({ odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null });
    // Nothing known: stays as saved.
    expect(startState(section({ condition: blank }), { ...prefill, readings: null }, null, newId)).toMatchObject({ readings: { odometerKm: null }, source: { kind: 'saved' } });
  });

  it('404 / empty data opens for manual entry', () => {
    expect(startState(null, null, null, newId)).toMatchObject({ marks: [], readings: { odometerKm: null }, source: { kind: 'none' } });
    expect(baselineSide(null)).toBeNull();
  });

  it('builds a schema-shaped payload without UI flags', () => {
    const p = buildPayload({ id: uuid(1), readings: { odometerKm: 1, energy: 'FUEL', fuelEighths: 2, batteryPct: 9 }, marks: [mark(5, { fromBaseline: true })], gps: { status: 'OK', lat: 1.3, lng: 103.8 }, capturedAt: 't' });
    expect(p.batteryPct).toBeNull();
    expect(p.marks[0]).not.toHaveProperty('fromBaseline');
    expect(p.marks[0].baselineMarkId).toBeNull();
  });
});

describe('gateModel', () => {
  const readings = { odometerKm: 1, energy: 'FUEL' as const, fuelEighths: 2, batteryPct: null };
  it('waits for confirmed readings, then for Major photos, then is ready', () => {
    const numbers = new Map([[uuid(1), 3], [uuid(2), 5]]);
    expect(computeGate({ readings, confirmed: false, missingPhotoIds: [], numbers })).toMatchObject({ ready: false, reason: 'Confirm the vehicle readings before signing.', progress: { filled: 1, total: 2 } });
    expect(computeGate({ readings, confirmed: true, missingPhotoIds: [uuid(2), uuid(1)], numbers })).toMatchObject({ ready: false, reason: 'Major damage needs a photo — marks 3, 5.', markId: uuid(2) });
    expect(computeGate({ readings, confirmed: true, missingPhotoIds: [], numbers })).toMatchObject({ ready: true, progress: { filled: 2, total: 2 } });
  });
  it('walk-around set (damage billing): a third gate item naming the missing angles; absent = unchanged', () => {
    const readings = { odometerKm: 41500, energy: 'FUEL' as const, fuelEighths: 5, batteryPct: null };
    const base = { readings, confirmed: true, missingPhotoIds: [], numbers: new Map<string, number>() };
    expect(computeGate({ ...base, missingAngles: ['INTERIOR', 'BOOT'] })).toEqual({
      ready: false, reason: 'Take the walk-around photos before signing — Interior cabin and Boot / cargo still needed.', markId: null, progress: { filled: 2, total: 3 },
    });
    expect(computeGate({ ...base, missingAngles: [] })).toMatchObject({ ready: true, progress: { filled: 3, total: 3 } });
    expect(computeGate({ ...base, confirmed: false, missingAngles: ['BOOT'] })).toMatchObject({ reason: 'Confirm the vehicle readings before signing.', progress: { filled: 1, total: 3 } });
    expect(computeGate(base)).toMatchObject({ ready: true, progress: { filled: 2, total: 2 } });
  });
  it('M5 #12: an angle whose shot is still uploading keeps the gate closed ("uploading"), so signing cannot hit a 409', () => {
    const readings = { odometerKm: 41500, energy: 'FUEL' as const, fuelEighths: 5, batteryPct: null };
    const base = { readings, confirmed: true, missingPhotoIds: [], numbers: new Map<string, number>(), missingAngles: [] };
    expect(computeGate({ ...base, uploadingAngles: ['BOOT'] })).toEqual({
      ready: false, reason: 'Walk-around photos still uploading — Boot / cargo. Wait a moment before signing.', markId: null, progress: { filled: 2, total: 3 },
    });
    expect(computeGate({ ...base, uploadingAngles: [] })).toMatchObject({ ready: true });
    expect(computeGate({ ...base, missingAngles: ['FRONT'], uploadingAngles: ['BOOT'] }).reason).toMatch(/^Take the walk-around photos/);
    expect(walkaroundGateOf(true, { missing: ['FRONT'], uploading: ['BOOT'] })).toEqual({ missingAngles: ['FRONT'], uploadingAngles: ['BOOT'] });
    expect(walkaroundGateOf(false, { missing: ['FRONT'], uploading: ['BOOT'] })).toEqual({});
  });
  it('maps GPS results to the payload', () => {
    expect(gpsPayload(null)).toEqual({ status: 'UNAVAILABLE' });
    expect(gpsPayload({ status: 'DENIED' })).toEqual({ status: 'DENIED' });
    expect(gpsPayload({ status: 'OK', lat: 1, lng: 2, accuracyM: 5 })).toEqual({ status: 'OK', lat: 1, lng: 2, accuracyM: 5 });
  });
});
