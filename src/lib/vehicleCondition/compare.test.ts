import { describe, expect, it } from 'vitest';
import { compareConditions, evBucketFor, fuelLabelFor, matchBaselineMarks, type CompareMark, type CompareSide } from './compare';

const mk = (id: string, o: Partial<CompareMark> = {}): CompareMark => ({
  id, view: 'LEFT', x: 0.5, y: 0.5, damageType: 'SCRATCH', severity: 'MINOR', status: 'NEW', ...o,
});
const side = (o: Partial<CompareSide> = {}): CompareSide => ({
  odometerKm: 1000, energy: 'FUEL', fuelEighths: 8, batteryPct: null, marks: [], ...o,
});

describe('matchBaselineMarks', () => {
  it('explicit baselineMarkId wins over proximity', () => {
    const m = matchBaselineMarks([mk('b1', { x: 0.1 }), mk('b2', { x: 0.5 })], [mk('c1', { x: 0.5, baselineMarkId: 'b1' })]);
    expect(m.get('c1')).toBe('b1');
  });
  it('matches by proximity, same view and type', () => {
    const m = matchBaselineMarks([mk('b1')], [mk('c1', { x: 0.53, y: 0.54 })]);
    expect(m.get('c1')).toBe('b1');
    expect(matchBaselineMarks([mk('b1')], [mk('c1', { x: 0.6 })]).size).toBe(0);
    expect(matchBaselineMarks([mk('b1')], [mk('c1', { view: 'RIGHT' })]).size).toBe(0);
  });
  it('different damage type is not matched', () => {
    expect(matchBaselineMarks([mk('b1')], [mk('c1', { damageType: 'DENT' })]).size).toBe(0);
  });
  it('one baseline cannot match twice; nearest wins', () => {
    const m = matchBaselineMarks([mk('b1')], [mk('c1', { x: 0.54 }), mk('c2', { x: 0.51 })]);
    expect(m.size).toBe(1);
    expect(m.get('c2')).toBe('b1');
  });
  it('explicit-claimed baseline is not reused by proximity', () => {
    const m = matchBaselineMarks([mk('b1')], [mk('c1', { baselineMarkId: 'b1' }), mk('c2', { x: 0.51 })]);
    expect(m.get('c1')).toBe('b1');
    expect(m.has('c2')).toBe(false);
  });
});

describe('compareConditions', () => {
  it('no baseline: all current marks are new, km null', () => {
    const r = compareConditions({
      baseline: null,
      current: side({ marks: [mk('c1'), mk('c2', { severity: 'MAJOR' })] }),
    });
    expect(r.newMarks).toEqual({ minor: 1, major: 1 });
    expect(r.preExisting).toBe(0);
    expect(r.carriedOver).toBe(0);
    expect(r.kmDriven).toBeNull();
    expect(r.fuelShortfallEighths).toBeNull();
  });
  it('classifies new / pre-existing / resolved / carried over', () => {
    const r = compareConditions({
      baseline: side({ marks: [mk('b1'), mk('b2', { x: 0.1 }), mk('b3', { x: 0.9 })] }),
      current: side({
        marks: [
          mk('c1', { status: 'PRE_EXISTING' }),
          mk('c2', { x: 0.1, status: 'RESOLVED' }),
          mk('c3', { x: 0.3, y: 0.9, severity: 'MAJOR' }),
        ],
      }),
    });
    expect(r).toMatchObject({ newMarks: { minor: 0, major: 1 }, preExisting: 1, resolved: 1, carriedOver: 1 });
  });
  it('km driven and odometer backwards', () => {
    expect(compareConditions({ baseline: side({ odometerKm: 1000 }), current: side({ odometerKm: 1250 }) }).kmDriven).toBe(250);
    const back = compareConditions({ baseline: side({ odometerKm: 1000 }), current: side({ odometerKm: 900 }) });
    expect(back.kmDriven).toBeNull();
    expect(back.odometerWentBackwards).toBe(true);
    const miss = compareConditions({ baseline: side({ odometerKm: null }), current: side() });
    expect(miss.kmDriven).toBeNull();
    expect(miss.odometerWentBackwards).toBe(false);
  });
  it('fuel shortfall (positive = less fuel now)', () => {
    expect(compareConditions({ baseline: side({ fuelEighths: 8 }), current: side({ fuelEighths: 5 }) }).fuelShortfallEighths).toBe(3);
    expect(compareConditions({ baseline: side({ fuelEighths: 4 }), current: side({ fuelEighths: 6 }) }).fuelShortfallEighths).toBe(-2);
  });
  it('EV drop', () => {
    const ev = (p: number | null) => side({ energy: 'EV', fuelEighths: null, batteryPct: p });
    const r = compareConditions({ baseline: ev(80), current: ev(55) });
    expect(r.evDropPct).toBe(25);
    expect(r.fuelShortfallEighths).toBeNull();
    expect(compareConditions({ baseline: ev(null), current: ev(55) }).evDropPct).toBeNull();
  });
  it('energy mismatch gives null for both', () => {
    const r = compareConditions({
      baseline: side({ energy: 'FUEL', fuelEighths: 8 }),
      current: side({ energy: 'EV', fuelEighths: null, batteryPct: 50 }),
    });
    expect(r.fuelShortfallEighths).toBeNull();
    expect(r.evDropPct).toBeNull();
  });
});

describe('evBucketFor', () => {
  it.each([
    [0, '<40%'], [39, '<40%'], [40, '<40%'], [45, '<40%'], [46, '>50%'], [49, '>50%'], [50, '>50%'],
    [59, '>50%'], [60, '>60%'], [69, '>60%'], [70, '>70%'], [79, '>70%'], [80, '>80%'], [100, '>80%'],
  ])('%i%% -> %s', (pct, label) => {
    expect(evBucketFor(pct)).toBe(label);
  });
});

describe('evBucketFor edge inputs', () => {
  it('clamps NaN, negatives and >100', () => {
    expect(evBucketFor(NaN)).toBe('<40%');
    expect(evBucketFor(-5)).toBe('<40%');
    expect(evBucketFor(150)).toBe('>80%');
  });
});

describe('fuelLabelFor', () => {
  it('clamps and rounds', () => {
    expect(fuelLabelFor(-1)).toBe('E');
    expect(fuelLabelFor(9)).toBe('F');
    expect(fuelLabelFor(3.6)).toBe('1/2');
    expect(fuelLabelFor(NaN)).toBe('E');
  });
  it('maps eighths to labels', () => {
    expect(fuelLabelFor(0)).toBe('E');
    expect(fuelLabelFor(4)).toBe('1/2');
    expect(fuelLabelFor(8)).toBe('F');
  });
});
