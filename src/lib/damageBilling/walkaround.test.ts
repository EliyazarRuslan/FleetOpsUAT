import { describe, expect, it } from 'vitest';
import {
  isWalkaroundAngle,
  missingWalkaroundAngles,
  walkaroundAngleLabel,
  WALKAROUND_ANGLES,
  walkaroundPhotoId,
  walkaroundRequired,
  walkaroundOffered,
} from './walkaround';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const COND = '3f2b8c1e-5d4a-4b7c-9e2f-1a2b3c4d5e6f';

describe('WALKAROUND_ANGLES', () => {
  it('is the eight-shot set in capture order, codes fit the 30-char angle column', () => {
    expect(WALKAROUND_ANGLES.map((a) => a.code)).toEqual(['FRONT', 'REAR', 'LEFT', 'RIGHT', 'DASHBOARD', 'FUEL_GAUGE', 'INTERIOR', 'BOOT']);
    expect(WALKAROUND_ANGLES.every((a) => a.code.length <= 30 && a.label.length > 0)).toBe(true);
  });

  it('labels the gauge and boot shots for every vehicle type', () => {
    expect(walkaroundAngleLabel('FUEL_GAUGE')).toBe('Fuel / EV gauge');
    expect(walkaroundAngleLabel('BOOT')).toBe('Boot / cargo');
    expect(walkaroundAngleLabel('NOT_A_CODE')).toBe('NOT_A_CODE');
    expect(walkaroundAngleLabel(null)).toBe('');
  });

  it('recognises only the known codes', () => {
    expect(isWalkaroundAngle('FRONT')).toBe(true);
    expect(isWalkaroundAngle('front')).toBe(false);
    expect(isWalkaroundAngle(undefined)).toBe(false);
  });
});

describe('missingWalkaroundAngles', () => {
  it('lists every angle without a WALKAROUND photo, in capture order', () => {
    const photos = [
      { kind: 'WALKAROUND', angle: 'REAR' },
      { kind: 'MARK', angle: 'FRONT' },
      { kind: 'WALKAROUND', angle: 'BOOT' },
      { kind: 'WALKAROUND', angle: null },
    ];
    expect(missingWalkaroundAngles(photos)).toEqual(['FRONT', 'LEFT', 'RIGHT', 'DASHBOARD', 'FUEL_GAUGE', 'INTERIOR']);
  });

  it('is empty once all eight are present', () => {
    expect(missingWalkaroundAngles(WALKAROUND_ANGLES.map((a) => ({ kind: 'WALKAROUND', angle: a.code })))).toEqual([]);
  });
});

describe('walkaroundPhotoId', () => {
  it('is a deterministic UUID v4 per (condition, angle)', () => {
    const a = walkaroundPhotoId(COND, 'FRONT');
    expect(a).toMatch(UUID_V4);
    expect(walkaroundPhotoId(COND, 'FRONT')).toBe(a);
  });

  it('differs across angles and conditions', () => {
    const ids = new Set(WALKAROUND_ANGLES.map((x) => walkaroundPhotoId(COND, x.code)));
    expect(ids.size).toBe(8);
    expect(walkaroundPhotoId('9f2b8c1e-5d4a-4b7c-9e2f-1a2b3c4d5e6f', 'FRONT')).not.toBe(walkaroundPhotoId(COND, 'FRONT'));
  });
});

describe('walkaroundRequired / walkaroundOffered', () => {
  it('is required only on the close-rental check-in, offered on check-in and check-out, never on a checklist', () => {
    expect(walkaroundRequired({ role: 'CHECK_IN', baselineFrom: 'open' })).toBe(true);
    expect(walkaroundRequired({ role: 'CHECK_IN' })).toBe(false); // SWOP hand-back: optional
    expect(walkaroundRequired({ role: 'CHECK_OUT' })).toBe(false);
    expect(walkaroundOffered({ role: 'CHECK_OUT' })).toBe(true);
    expect(walkaroundOffered({ role: 'CHECK_IN' })).toBe(true);
    expect(walkaroundOffered({ role: 'CHECKLIST' })).toBe(false);
  });

  it('a CHECKLIST leg is held only when its template asks for the set (pre-open); the CCE checklist is unchanged', () => {
    expect(walkaroundRequired({ role: 'CHECKLIST', walkaround: 'REQUIRED' })).toBe(true);
    expect(walkaroundRequired({ role: 'CHECKLIST' })).toBe(false);
    expect(walkaroundRequired({ role: 'CHECKLIST', walkaround: 'OFFERED' })).toBe(false);
    expect(walkaroundOffered({ role: 'CHECKLIST', walkaround: 'REQUIRED' })).toBe(true);
    expect(walkaroundOffered({ role: 'CHECKLIST', walkaround: 'OFFERED' })).toBe(true);
  });
});
