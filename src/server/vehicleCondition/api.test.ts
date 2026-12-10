import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ findBaseline: vi.fn(), findPreopenBaseline: vi.fn() }));
vi.mock('./store.read', () => ({ findBaseline: m.findBaseline }));
vi.mock('@/server/preopen/baseline', () => ({ findPreopenBaseline: m.findPreopenBaseline }));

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

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('baselineFor — a Close leg voucher (rental voucher split)', () => {
  // A one-leg Close has no `open` section of its own: the own-voucher lookup finds nothing and the
  // plate's newest locked CHECK_OUT — the Open voucher it follows — is the baseline (fallback not disabled).
  const CLOSE_SECTION = { sectionKey: 'close', category: 'RENTAL' } as const;

  it('resolves to the linked Open voucher’s locked CHECK_OUT for the same plate', async () => {
    m.findBaseline.mockResolvedValue(dto({ voucherId: 77, sectionKey: 'open', vehicleNumber: 'SNB1' }));
    const b = await baselineFor(CHECK_IN, 90, 'SNB1', { callerOnJob: true }, CLOSE_SECTION);
    expect(m.findBaseline).toHaveBeenCalledWith({ vehicleNumber: 'SNB1', sameVoucher: { voucherId: 90, sectionKey: 'open' } });
    expect(b).toMatchObject({ voucherId: 77, sectionKey: 'open', role: 'CHECK_OUT', vehicleNumber: 'SNB1', odometerKm: 7777 });
  });

  it('a Close on another job’s Open shows the limited view only', async () => {
    m.findBaseline.mockResolvedValue(dto({ voucherId: 77 }));
    const b = await baselineFor(CHECK_IN, 90, 'SNB1', { callerOnJob: false }, CLOSE_SECTION);
    expect(b?.odometerKm).toBeNull();
  });
});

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
    expect(m.findPreopenBaseline).not.toHaveBeenCalled();
  });

  it('is nothing while that section is not signed, and nothing without a plate', async () => {
    m.findBaseline.mockResolvedValue(null);
    expect(await baselineFor(CAR_OUT, 42, 'SNB1', { callerOnJob: true })).toBeNull();
    m.findBaseline.mockClear();
    expect(await baselineFor(CAR_OUT, 42, null, { callerOnJob: true })).toBeNull();
    expect(m.findBaseline).not.toHaveBeenCalled();
  });

  it('with pre-open QC on too: an exchange check-out still carries its own check-in, not a pre-open', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    m.findBaseline.mockResolvedValue(dto({ voucherId: 42, sectionKey: 'cust-in', role: 'CHECK_IN' }));
    const b = await baselineFor(CAR_OUT, 42, 'SNB1', { callerOnJob: true }, { sectionKey: 'cust-out', category: 'EXCHANGE' });
    expect(b?.sectionKey).toBe('cust-in');
    expect(m.findPreopenBaseline).not.toHaveBeenCalled();
  });
});

describe('baselineFor — rental open leg: the QC-passed pre-open (plan Task 4.14)', () => {
  const OPEN = { role: 'CHECK_OUT', vehicle: 'PRIMARY' } as never;
  const RENTAL_OPEN = { sectionKey: 'open', category: 'RENTAL' } as const;
  const preopen = () => dto({ id: 'pre-1', voucherId: 900, sectionKey: 'bodywork', role: 'CHECKLIST', odometerKm: 5000 });

  it('flag off: exactly today — null for CHECK_OUT, no lookup of any kind', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(await baselineFor(OPEN, 42, 'SNB1', { callerOnJob: true }, RENTAL_OPEN)).toBeNull();
    expect(m.findPreopenBaseline).not.toHaveBeenCalled();
    expect(m.findBaseline).not.toHaveBeenCalled();
  });

  it('flag on: the rental open leg asks for the pre-open baseline of its own (voucher, section, plate)', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.findPreopenBaseline.mockResolvedValue(preopen());
    const b = await baselineFor(OPEN, 42, 'SNB1', { callerOnJob: true }, RENTAL_OPEN);
    expect(m.findPreopenBaseline).toHaveBeenCalledWith({ voucherId: 42, sectionKey: 'open', plate: 'SNB1' });
    expect(m.findBaseline).not.toHaveBeenCalled();
    expect(b?.id).toBe('pre-1');
    expect(b?.odometerKm).toBe(5000);
  });

  it('flag on, nothing passed: null', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.findPreopenBaseline.mockResolvedValue(null);
    expect(await baselineFor(OPEN, 42, 'SNB1', { callerOnJob: true }, RENTAL_OPEN)).toBeNull();
  });

  it('visibility unchanged: a caller not on the job sees the limited view of the pre-open', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.findPreopenBaseline.mockResolvedValue(preopen());
    const b = await baselineFor(OPEN, 42, 'SNB1', { callerOnJob: false }, RENTAL_OPEN);
    expect(b).toMatchObject({ id: 'pre-1', odometerKm: null, fuelEighths: null, inspectorName: null });
    expect(b?.marks[0].note).toBe('');
  });

  it.each([
    ['SWOP replacement-vehicle (E6)', { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' }, { sectionKey: 'replacement-vehicle', category: 'EXCHANGE' }],
    ['a non-rental template', OPEN, { sectionKey: 'open', category: 'EXCHANGE' }],
    ['no section context (older caller)', OPEN, undefined],
    ['a CHECKLIST section', { role: 'CHECKLIST', vehicle: 'PRIMARY' }, { sectionKey: 'vehicle', category: 'CHECKLIST' }],
  ])('flag on, %s: no pre-open baseline', async (_label, spec, section) => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    expect(await baselineFor(spec as never, 42, 'SNB1', { callerOnJob: true }, section as never)).toBeNull();
    expect(m.findPreopenBaseline).not.toHaveBeenCalled();
  });

  it('flag on, no plate: null, no lookup', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    expect(await baselineFor(OPEN, 42, null, { callerOnJob: true }, RENTAL_OPEN)).toBeNull();
    expect(m.findPreopenBaseline).not.toHaveBeenCalled();
  });

  it('the close leg (CHECK_IN) still uses findBaseline, with the flag on too', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.findBaseline.mockResolvedValue(dto({ voucherId: 42 }));
    await baselineFor(CHECK_IN, 42, 'SNB1', { callerOnJob: true }, { sectionKey: 'close', category: 'RENTAL' });
    expect(m.findBaseline).toHaveBeenCalledWith({ vehicleNumber: 'SNB1', sameVoucher: { voucherId: 42, sectionKey: 'open' } });
    expect(m.findPreopenBaseline).not.toHaveBeenCalled();
  });

  it('compare for an open leg against the pre-open: pins carried over, deltas computed (the phone shows a compare for CHECK_IN only)', () => {
    const openLeg = dto({ id: 'c-open', voucherId: 42, role: 'CHECK_OUT', odometerKm: 5000, fuelEighths: 8, marks: [] });
    const cmp = compareWith(preopen(), openLeg);
    expect(cmp.carriedOver).toBe(1);
    expect(cmp.kmDriven).toBe(0);
  });
});
