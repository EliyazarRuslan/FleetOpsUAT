import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildConditionModel, gpsLine, MAX_CONDITION_PHOTOS, pinStyle } from './conditionModel';
import { condition, conditionPair, mark, photo } from './__fixtures__/condition';

describe('buildConditionModel — views and pins', () => {
  it('draws TOP always plus only the views that carry marks, in print order', () => {
    const { out, inn } = conditionPair();
    expect(buildConditionModel(out, null).views.map((v) => v.view)).toEqual(['TOP', 'LEFT', 'FRONT']);
    expect(buildConditionModel(inn, out).views.map((v) => v.view)).toEqual(['TOP', 'LEFT', 'RIGHT', 'FRONT', 'REAR']);
    expect(buildConditionModel(condition(), null).views.map((v) => v.view)).toEqual(['TOP']);
  });

  it('numbers pins in mark order and colours them by status / severity', () => {
    const { out, inn } = conditionPair();
    const pins = buildConditionModel(inn, out).views.flatMap((v) => v.pins).sort((a, b) => a.number - b.number);
    expect(pins.map((p) => [p.number, p.style])).toEqual([
      [1, 'PRE_EXISTING'], [2, 'RESOLVED'], [3, 'PRE_EXISTING'], [4, 'NEW_MAJOR'], [5, 'NEW_MINOR'],
    ]);
    expect(pins[3]).toMatchObject({ x: 0.7, y: 0.45 });
  });

  it('maps every status/severity pair to a pin style', () => {
    expect(pinStyle('NEW', 'MINOR')).toBe('NEW_MINOR');
    expect(pinStyle('NEW', 'MAJOR')).toBe('NEW_MAJOR');
    expect(pinStyle('PRE_EXISTING', 'MAJOR')).toBe('PRE_EXISTING');
    expect(pinStyle('RESOLVED', 'MINOR')).toBe('RESOLVED');
  });

  it('carries the registry outline for each view', () => {
    const v = buildConditionModel(condition(), null).views[0];
    expect(v.def.paths[0]).toMatch(/^M /);
    expect(v.def.viewBox).toEqual({ w: 200, h: 400 });
  });
});

describe('buildConditionModel — table', () => {
  it('builds one row per mark with view/zone, labels and a note placeholder', () => {
    const { out, inn } = conditionPair();
    const rows = buildConditionModel(inn, out).rows;
    expect(rows[0]).toEqual({
      no: '1', place: 'Left side / Front door (L)', type: 'Scratch', severity: 'Minor', status: 'Pre-existing',
      note: 'Light scuff near handle',
    });
    expect(rows[1]).toMatchObject({ status: 'Resolved', type: 'Chip', note: '-' });
  });

  it('resolves a missing zone from the diagram registry', () => {
    const c = condition({ marks: [mark('a', { zone: null, view: 'TOP', x: 0.5, y: 0.5 })] });
    expect(buildConditionModel(c, null).rows[0].place).toMatch(/^Top \/ .+/);
  });
});

describe('buildConditionModel — readings', () => {
  it('compares against the baseline: damage counts, km driven, fuel shortfall, GPS unavailable', () => {
    const { out, inn } = conditionPair();
    expect(buildConditionModel(inn, out).readings).toEqual([
      'Damage: 1 new major, 1 new minor, 2 pre-existing, 1 resolved',
      'Odometer: 12,480 km (135 km driven since check-out)',
      'Fuel: 1/2 (2/8 short of check-out)',
      'Location unavailable',
      'Inspected by Ahmad Tan - 22 Oct 2026, 10:30 SGT',
    ]);
  });

  it('prints plain readings without a baseline', () => {
    const { out } = conditionPair();
    expect(buildConditionModel(out, null).readings).toEqual([
      'Damage: 1 new major, 2 new minor, 0 pre-existing, 0 resolved',
      'Odometer: 12,345 km',
      'Fuel: 3/4',
      'Location: 1.352100, 103.819800 ±12 m',
      'Inspected by Ahmad Tan - 20 Oct 2026, 14:05 SGT',
    ]);
  });

  it('handles EV, a backwards odometer, no marks and missing readings', () => {
    const base = condition({ energy: 'EV', fuelEighths: null, batteryPct: 80, odometerKm: 500 });
    const cur = condition({ id: 'x', role: 'CHECK_IN', energy: 'EV', fuelEighths: null, batteryPct: 62, odometerKm: 400 });
    const r = buildConditionModel(cur, base).readings;
    expect(r).toContain('Battery: 62% (18% lower than check-out)');
    expect(r).toContain('Odometer: 400 km (lower than at check-out - check reading)');
    expect(r[0]).toBe('Damage: none recorded');
    const bare = buildConditionModel(condition({ odometerKm: null, energy: null, fuelEighths: null, inspectorName: null, capturedAt: null }), null);
    expect(bare.readings).toEqual(['Damage: none recorded', 'Odometer: not recorded', 'Location: 1.352100, 103.819800 ±12 m', 'Inspected by -']);
  });

  it('prints the job location (address / workshop) over the GPS; GPS only when the job has none', () => {
    const { out, inn } = conditionPair();
    expect(buildConditionModel(inn, out, 'Blk 1 Toa Payoh Lor 1').readings).toContain('Location: Blk 1 Toa Payoh Lor 1');
    expect(buildConditionModel(inn, out, 'Blk 1 Toa Payoh Lor 1').readings).not.toContain('Location unavailable');
    expect(buildConditionModel(out, null, 'Blk 1').readings).toContain('Location: Blk 1');
    expect(buildConditionModel(out, null, '   ').readings).toContain('Location: 1.352100, 103.819800 ±12 m');
    expect(buildConditionModel(inn, out, null).readings).toContain('Location unavailable');
  });

  it('formats the GPS line', () => {
    expect(gpsLine({ status: 'OK', lat: 1.3521, lng: 103.8198, accuracyM: null })).toBe('1.352100, 103.819800');
    expect(gpsLine({ status: 'OK', lat: null, lng: 1, accuracyM: 3 })).toBe('Location unavailable');
  });
});

describe('buildConditionModel — photos', () => {
  it('lists mark photos by mark number first, then the rest, with captions', () => {
    const { out, inn } = conditionPair();
    expect(buildConditionModel(inn, out).photos.map((p) => p.caption)).toEqual(['Mark 4', 'Mark 4', 'Mark 5', 'Dashboard']);
    expect(buildConditionModel(out, null).photos.map((p) => p.caption)).toEqual(['Mark 3', 'Walkaround - front left']);
  });

  it('prints stamped urls only and drops unsafe ones', () => {
    const c = condition({ photos: [photo('a'), photo('b', { url: 'javascript:alert(1)', kind: 'OTHER' })] });
    const m = buildConditionModel(c, null);
    expect(m.photos.map((p) => p.url)).toEqual(['/uploads/vehicle-condition/c/mu-1/a.jpg']);
    expect(m.photos.every((p) => !p.url.includes('.orig.'))).toBe(true);
  });

  it(`caps the sheet at ${MAX_CONDITION_PHOTOS} and counts the rest`, () => {
    const c = condition({ photos: Array.from({ length: 30 }, (_, i) => photo(`p${i}`, { kind: 'OTHER' })) });
    const m = buildConditionModel(c, null);
    expect(m.photos).toHaveLength(MAX_CONDITION_PHOTOS);
    expect(m.hiddenPhotos).toBe(6);
  });

  it('titles the block by role and names the vehicle + diagram', () => {
    const m = buildConditionModel(condition({ role: 'CHECKLIST', diagramType: 'VAN' }), null);
    expect(m.title).toBe('Vehicle condition - Checklist');
    expect(m.vehicleLine).toBe('SNB4821K  ·  Van');
  });
});

describe('buildConditionModel — walk-around set (damage billing)', () => {
  afterEach(() => vi.unstubAllEnvs());
  const c = () => condition({
    marks: [mark('m-1')],
    photos: [
      photo('d', { kind: 'DASHBOARD' }),
      photo('w-boot', { kind: 'WALKAROUND', angle: 'BOOT' }),
      photo('mk', { markId: 'm-1' }),
      photo('w-front', { kind: 'WALKAROUND', angle: 'FRONT' }),
      photo('w-gauge', { kind: 'WALKAROUND', angle: 'FUEL_GAUGE' }),
    ],
  });

  it('flag on: mark photos, then the set in capture order labelled by angle, then the rest', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    expect(buildConditionModel(c(), null).photos.map((p) => p.caption)).toEqual([
      'Mark 1', 'Walk-around - Front', 'Walk-around - Fuel / EV gauge', 'Walk-around - Boot / cargo', 'Dashboard',
    ]);
  });

  it('flag on: still inside the photo cap — the overflow is summarised', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    const marks = Array.from({ length: 24 }, (_, i) => photo(`mk${i}`, { markId: 'm-1' }));
    const m = buildConditionModel(condition({ marks: [mark('m-1')], photos: [...marks, photo('w', { kind: 'WALKAROUND', angle: 'FRONT' })] }), null);
    expect(m.photos).toHaveLength(MAX_CONDITION_PHOTOS);
    expect(m.hiddenPhotos).toBe(1);
  });

  it('pre-open on alone: the set is ordered and captioned by angle, as with damage billing', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    expect(buildConditionModel(c(), null).photos.map((p) => p.caption)).toEqual([
      'Mark 1', 'Walk-around - Front', 'Walk-around - Fuel / EV gauge', 'Walk-around - Boot / cargo', 'Dashboard',
    ]);
  });

  it('flag off: unchanged order and captions', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(buildConditionModel(c(), null).photos.map((p) => p.caption)).toEqual([
      'Mark 1', 'Dashboard', 'Walkaround - BOOT', 'Walkaround - FRONT', 'Walkaround - FUEL_GAUGE',
    ]);
  });
});
