import { describe, expect, it } from 'vitest';
import { conditionInputSchema, markInputSchema, marksMissingPhotos, photoInputSchema, assertPhotoLimit, LIMITS, photoBudget, withinPhotoLimit } from './schemas';
import { walkaroundPhotoId } from '@/lib/damageBilling/walkaround';

const U1 = '3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b';
const U2 = '4a3b9c2f-6b5e-4f70-9bac-1d2e3f4a5b6c';
const mark = (o: Record<string, unknown> = {}) => ({
  id: U1, view: 'LEFT', x: 0.5, y: 0.5, damageType: 'SCRATCH', severity: 'MINOR', status: 'NEW', ...o,
});
const gpsOk = { status: 'OK', lat: 1.3521, lng: 103.8198, accuracyM: 12 };
const cond = (o: Record<string, unknown> = {}) => ({
  id: U2, odometerKm: 1000, energy: 'FUEL', fuelEighths: 4, batteryPct: null, remarks: '',
  gps: gpsOk, capturedAt: '2026-10-21T08:00:00.000Z', marks: [mark()], ...o,
});

describe('markInputSchema', () => {
  it('accepts a valid mark with defaults', () => {
    const r = markInputSchema.parse(mark());
    expect(r.note).toBe('');
  });
  it('rejects uuid v1', () => {
    expect(markInputSchema.safeParse(mark({ id: 'c232ab00-9414-11ec-b3c8-9e6bdeced846' })).success).toBe(false);
  });
  it('bounds coordinates and rounds to 4dp', () => {
    expect(markInputSchema.safeParse(mark({ x: -0.01 })).success).toBe(false);
    expect(markInputSchema.safeParse(mark({ y: 1.01 })).success).toBe(false);
    expect(markInputSchema.parse(mark({ x: 0.123456, y: 1 }))).toMatchObject({ x: 0.1235, y: 1 });
  });
  it('strips control chars, trims and caps note', () => {
    expect(markInputSchema.parse(mark({ note: '  a\u0000b\nc\u0085 ' })).note).toBe('a b c');
    expect(markInputSchema.safeParse(mark({ note: 'x'.repeat(301) })).success).toBe(false);
    expect(markInputSchema.safeParse(mark({ note: 'x'.repeat(300) })).success).toBe(true);
  });
  it('validates enums and baselineMarkId', () => {
    expect(markInputSchema.safeParse(mark({ view: 'UP' })).success).toBe(false);
    expect(markInputSchema.safeParse(mark({ status: 'GONE' })).success).toBe(false);
    expect(markInputSchema.safeParse(mark({ baselineMarkId: U2 })).success).toBe(true);
    expect(markInputSchema.safeParse(mark({ baselineMarkId: null })).success).toBe(true);
    expect(markInputSchema.safeParse(mark({ baselineMarkId: 'nope' })).success).toBe(false);
  });
});

describe('conditionInputSchema', () => {
  it('accepts a valid payload', () => {
    expect(conditionInputSchema.safeParse(cond()).success).toBe(true);
  });
  it('rejects unknown keys', () => {
    expect(conditionInputSchema.safeParse(cond({ extra: 1 })).success).toBe(false);
  });
  it('bounds odometer', () => {
    expect(conditionInputSchema.safeParse(cond({ odometerKm: -1 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ odometerKm: 2_000_001 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ odometerKm: 2_000_000 })).success).toBe(true);
    expect(conditionInputSchema.safeParse(cond({ odometerKm: 1.5 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ odometerKm: null })).success).toBe(true);
  });
  it('bounds fuel and battery', () => {
    expect(conditionInputSchema.safeParse(cond({ fuelEighths: 9 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ fuelEighths: -1 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ energy: 'EV', fuelEighths: null, batteryPct: 101 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ energy: 'EV', fuelEighths: null, batteryPct: 100 })).success).toBe(true);
  });
  it('energy consistency', () => {
    expect(conditionInputSchema.safeParse(cond({ energy: 'FUEL', batteryPct: 50 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ energy: 'EV', fuelEighths: 4, batteryPct: 50 })).success).toBe(false);
  });
  it('cleanliness optional/nullable enum', () => {
    expect(conditionInputSchema.safeParse(cond({ cleanliness: 'DIRTY' })).success).toBe(true);
    expect(conditionInputSchema.safeParse(cond({ cleanliness: null })).success).toBe(true);
    expect(conditionInputSchema.safeParse(cond({ cleanliness: 'FILTHY' })).success).toBe(false);
  });
  it('remarks stripped and capped', () => {
    expect(conditionInputSchema.parse(cond({ remarks: ' a\tb ' })).remarks).toBe('a b');
    expect(conditionInputSchema.safeParse(cond({ remarks: 'x'.repeat(1001) })).success).toBe(false);
  });
  it('gps refine and bounds', () => {
    expect(conditionInputSchema.safeParse(cond({ gps: { status: 'DENIED' } })).success).toBe(true);
    expect(conditionInputSchema.safeParse(cond({ gps: { status: 'OK' } })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ gps: { ...gpsOk, lat: 91 } })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ gps: { ...gpsOk, lng: -181 } })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ gps: { ...gpsOk, accuracyM: 100001 } })).success).toBe(false);
    expect(conditionInputSchema.parse(cond({ gps: { ...gpsOk, lat: 1.12345678 } })).gps.lat).toBe(1.123457);
  });
  it('accuracyM accepts floats and rounds', () => {
    expect(conditionInputSchema.parse(cond({ gps: { ...gpsOk, accuracyM: 12.6 } })).gps.accuracyM).toBe(13);
  });
  it('energy null requires null fuel and battery', () => {
    expect(conditionInputSchema.safeParse(cond({ energy: null, fuelEighths: 3 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ energy: null, fuelEighths: null, batteryPct: 5 })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ energy: null, fuelEighths: null, batteryPct: null })).success).toBe(true);
  });
  it('remarks keep newlines but strip other controls', () => {
    expect(conditionInputSchema.parse(cond({ remarks: 'a\nb\tc\u0000' })).remarks).toBe('a\nb c');
  });
  it('capturedAt must be ISO datetime', () => {
    expect(conditionInputSchema.safeParse(cond({ capturedAt: 'yesterday' })).success).toBe(false);
  });
  it('marks: max count and unique ids', () => {
    expect(conditionInputSchema.safeParse(cond({ marks: [mark(), mark()] })).success).toBe(false);
    const many = Array.from({ length: LIMITS.MAX_MARKS + 1 }, (_, i) =>
      mark({ id: `3f2b8c1e-5a4d-4e6f-8a9b-${String(i).padStart(12, '0')}` }));
    expect(conditionInputSchema.safeParse(cond({ marks: many })).success).toBe(false);
    expect(conditionInputSchema.safeParse(cond({ marks: many.slice(0, 60) })).success).toBe(true);
  });
});

describe('markInputSchema strictness', () => {
  it('rejects unknown keys', () => {
    expect(markInputSchema.safeParse(mark({ zone: 'x' })).success).toBe(false);
  });
});

describe('photoInputSchema', () => {
  const photo = (o: Record<string, unknown> = {}) => ({ id: U1, conditionId: U2, kind: 'MARK', ...o });
  it('accepts valid and optional fields', () => {
    expect(photoInputSchema.safeParse(photo()).success).toBe(true);
    expect(photoInputSchema.safeParse(photo({ markId: null, angle: 'front', takenAt: '2026-10-21T08:00:00Z' })).success).toBe(true);
  });
  it('rejects bad ids, kind, unknown keys, long angle, bad date', () => {
    expect(photoInputSchema.safeParse(photo({ id: 'c232ab00-9414-11ec-b3c8-9e6bdeced846' })).success).toBe(false);
    expect(photoInputSchema.safeParse(photo({ markId: 'x' })).success).toBe(false);
    expect(photoInputSchema.safeParse(photo({ kind: 'VIDEO' })).success).toBe(false);
    expect(photoInputSchema.safeParse(photo({ extra: 1 })).success).toBe(false);
    expect(photoInputSchema.safeParse(photo({ angle: 'x'.repeat(31) })).success).toBe(false);
    expect(photoInputSchema.safeParse(photo({ takenAt: 'soon' })).success).toBe(false);
  });
  it('strips control chars in angle', () => {
    expect(photoInputSchema.parse(photo({ angle: ' a\nb ' })).angle).toBe('a b');
  });
  it('assertPhotoLimit', () => {
    expect(() => assertPhotoLimit(LIMITS.MAX_PHOTOS)).not.toThrow();
    expect(() => assertPhotoLimit(LIMITS.MAX_PHOTOS + 1)).toThrow();
  });
  it('one shared budget of 40 when the walk-around set is off (unchanged)', () => {
    expect(photoBudget('WALKAROUND', false)).toEqual({ max: 40, scope: 'ALL' });
    expect(photoBudget('MARK', false)).toEqual({ max: 40, scope: 'ALL' });
  });
  it('walk-around photos get their own 8 and never eat the 40 mark photos', () => {
    expect(photoBudget('WALKAROUND', true)).toEqual({ max: LIMITS.MAX_WALKAROUND_PHOTOS, scope: 'WALKAROUND' });
    expect(photoBudget('MARK', true)).toEqual({ max: 40, scope: 'NOT_WALKAROUND' });
    expect(photoBudget('DASHBOARD', true).scope).toBe('NOT_WALKAROUND');
    expect(withinPhotoLimit(8, photoBudget('WALKAROUND', true))).toBe(true);
    expect(withinPhotoLimit(9, photoBudget('WALKAROUND', true))).toBe(false);
    expect(() => assertPhotoLimit(9, photoBudget('WALKAROUND', true))).toThrow('max 8');
  });
  it('accepts the deterministic walk-around photo id', () => {
    expect(photoInputSchema.safeParse(photo({ id: walkaroundPhotoId(U2, 'FUEL_GAUGE'), kind: 'WALKAROUND', angle: 'FUEL_GAUGE' })).success).toBe(true);
  });
});

describe('marksMissingPhotos', () => {
  const m = (id: string, severity: 'MINOR' | 'MAJOR', status: 'NEW' | 'PRE_EXISTING') => ({ id, severity, status });
  it('returns MAJOR NEW marks without photos only', () => {
    const marks = [m('a', 'MAJOR', 'NEW'), m('b', 'MAJOR', 'NEW'), m('c', 'MINOR', 'NEW'), m('d', 'MAJOR', 'PRE_EXISTING')];
    expect(marksMissingPhotos(marks, new Set(['b']))).toEqual(['a']);
    expect(marksMissingPhotos(marks, new Set())).toEqual(['a', 'b']);
  });
});
