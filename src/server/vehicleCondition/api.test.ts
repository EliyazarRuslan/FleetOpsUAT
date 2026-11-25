import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ findBaseline: vi.fn() }));
vi.mock('./store.read', () => ({ findBaseline: m.findBaseline }));

import { baselineFor, baselineView, compareWith } from './api';
import type { ConditionDto } from './rows';

const CHECK_IN = { role: 'CHECK_IN', baselineFrom: 'open' } as never;

function dto(over: Partial<ConditionDto> = {}): ConditionDto {
  return {
    id: 'c-base', voucherId: 77, sectionKey: 'open', role: 'CHECK_OUT', vehicleNumber: 'SNB1', chassisNo: 'CH-9',
    agreementNo: 'AG-9', jobId: 'job-9', visitSeq: 1, diagramType: 'VAN', odometerKm: 7777, energy: 'FUEL',
    fuelEighths: 6, batteryPct: null, cleanliness: 'CLEAN', remarks: 'other remarks',
    gps: { status: 'OK', lat: 1.3, lng: 103.8, accuracyM: 5 }, inspectorMobileUserId: 'mu-b', inspectorName: 'Bala',
    capturedAt: '2026-10-20T00:00:00.000Z', baselineConditionId: null, lockedAt: '2026-10-20T00:00:00.000Z',
    createdAt: null, updatedAt: null,
    marks: [{
      id: 'm1', view: 'LEFT', x: 0.4, y: 0.5, zone: 'Left door', damageType: 'DENT', severity: 'MAJOR',
      note: 'customer said kid did it', status: 'NEW', baselineMarkId: null, createdAt: null,
    }],
    ...over,
  } as ConditionDto;
}

const current = dto({ id: 'c-now', voucherId: 42, role: 'CHECK_IN', odometerKm: 8000, fuelEighths: 4, marks: [] });

beforeEach(() => vi.clearAllMocks());

describe('baselineFor — cross-voucher access (spec §7, review M2)', () => {
  it('same voucher: full baseline regardless of job access', async () => {
    m.findBaseline.mockResolvedValue(dto({ voucherId: 42 }));
    const b = await baselineFor(CHECK_IN, 42, 'SNB1', { callerOnJob: false });
    expect(b?.odometerKm).toBe(7777);
    expect(b?.marks[0].note).toBe('customer said kid did it');
  });

  it('another voucher, caller on this voucher’s job: full baseline', async () => {
    m.findBaseline.mockResolvedValue(dto());
    const b = await baselineFor(CHECK_IN, 42, 'SNB1', { callerOnJob: true });
    expect(b?.odometerKm).toBe(7777);
    expect(b?.marks[0].note).toBe('customer said kid did it');
  });

  it('another voucher, manual / no job access: mark positions, type and severity only', async () => {
    m.findBaseline.mockResolvedValue(dto());
    const b = await baselineFor(CHECK_IN, 42, 'SNB1', { callerOnJob: false });
    const view = JSON.stringify(baselineView(b!));
    for (const secret of ['7777', 'customer said', 'Bala', 'mu-b', 'AG-9', 'CH-9', '103.8', 'other remarks']) {
      expect(view, secret).not.toContain(secret);
      expect(JSON.stringify(b), secret).not.toContain(secret);
    }
    expect(baselineView(b!).marks[0]).toMatchObject({ id: 'm1', view: 'LEFT', x: 0.4, y: 0.5, damageType: 'DENT', severity: 'MAJOR', note: '' });
    expect(baselineView(b!)).toMatchObject({ odometerKm: null, fuelEighths: null, batteryPct: null });
  });

  it('the compare cannot leak the limited baseline’s readings through deltas', async () => {
    m.findBaseline.mockResolvedValue(dto());
    const b = await baselineFor(CHECK_IN, 42, 'SNB1', { callerOnJob: false });
    const cmp = compareWith(b, current);
    expect(cmp.kmDriven).toBeNull();
    expect(cmp.fuelShortfallEighths).toBeNull();
    expect(cmp.carriedOver).toBe(1);
  });

  it('no baseline for non-CHECK_IN roles or without a plate', async () => {
    expect(await baselineFor({ role: 'CHECK_OUT' } as never, 42, 'SNB1', { callerOnJob: true })).toBeNull();
    expect(await baselineFor(CHECK_IN, 42, null, { callerOnJob: true })).toBeNull();
    expect(m.findBaseline).not.toHaveBeenCalled();
  });
});

describe('baselineFor — exchange replacement returned: its own voucher’s hand-over only', () => {
  const REPL_IN = { role: 'CHECK_IN', vehicle: 'REPLACEMENT', baselineFrom: 'repl-out' } as never;

  it('asks for this voucher’s hand-over only — never the replacement’s record on another voucher', async () => {
    m.findBaseline.mockResolvedValue(null);
    expect(await baselineFor(REPL_IN, 35, 'SMD6240J', { callerOnJob: true })).toBeNull();
    expect(m.findBaseline).toHaveBeenCalledWith({
      vehicleNumber: 'SMD6240J', sameVoucher: { voucherId: 35, sectionKey: 'repl-out' }, sameVoucherOnly: true,
    });
  });

  it('a rental close keeps the fall back to the plate’s latest check-out (its open may be on another voucher)', async () => {
    m.findBaseline.mockResolvedValue(null);
    await baselineFor({ role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' } as never, 42, 'SNB1', { callerOnJob: true });
    expect(m.findBaseline).toHaveBeenCalledWith({ vehicleNumber: 'SNB1', sameVoucher: { voucherId: 42, sectionKey: 'open' } });
  });

  it('the customer’s car coming in (no section named) still compares with its latest check-out anywhere', async () => {
    m.findBaseline.mockResolvedValue(null);
    await baselineFor({ role: 'CHECK_IN', vehicle: 'PRIMARY' } as never, 35, 'SPK8716T', { callerOnJob: true });
    expect(m.findBaseline).toHaveBeenCalledWith({ vehicleNumber: 'SPK8716T' });
  });
});

describe('baselineFor — a check-out that carries an earlier section of its own voucher (exchange: customer car out)', () => {
  const CAR_OUT = { role: 'CHECK_OUT', vehicle: 'PRIMARY', carryFrom: 'cust-in' } as never;

  it('is that section of the same voucher only — never the plate’s last check-out from another voucher', async () => {
    m.findBaseline.mockResolvedValue(dto({ voucherId: 42, sectionKey: 'cust-in', role: 'CHECK_IN' }));
    const b = await baselineFor(CAR_OUT, 42, 'SNB1', { callerOnJob: false });
    expect(m.findBaseline).toHaveBeenCalledWith({ vehicleNumber: 'SNB1', sameVoucher: { voucherId: 42, sectionKey: 'cust-in' }, sameVoucherOnly: true });
    expect(b?.marks[0].note).toBe('customer said kid did it');
  });

  it('is nothing while that section is not signed, and nothing without a plate', async () => {
    m.findBaseline.mockResolvedValue(null);
    expect(await baselineFor(CAR_OUT, 42, 'SNB1', { callerOnJob: true })).toBeNull();
    m.findBaseline.mockClear();
    expect(await baselineFor(CAR_OUT, 42, null, { callerOnJob: true })).toBeNull();
    expect(m.findBaseline).not.toHaveBeenCalled();
  });
});
