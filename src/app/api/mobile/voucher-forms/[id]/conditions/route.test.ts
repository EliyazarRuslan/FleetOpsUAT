import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  rate: vi.fn(),
  owner: vi.fn(),
  upsert: vi.fn(),
  conds: vi.fn(),
  ctx: vi.fn(),
  prefill: vi.fn(),
  baseline: vi.fn(),
  preopenBaseline: vi.fn(),
  jobAccess: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({ read: true, request: () => ({}) })) }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.jobAccess }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.owner,
  findTemplate: (t: string) => findVoucherTemplate(t),
}));
vi.mock('@/server/vehicleCondition/store.read', () => ({ findBaseline: m.baseline }));
vi.mock('@/server/preopen/baseline', () => ({ findPreopenBaseline: m.preopenBaseline }));
vi.mock('@/server/vehicleCondition/store', async () => {
  const errors = await vi.importActual<typeof import('@/server/vehicleCondition/errors')>('@/server/vehicleCondition/errors');
  return {
    ConditionError: errors.ConditionError,
    conditionSpecFor: (tpl: { sections: { key: string; condition?: unknown }[] }, key: string) =>
      tpl.sections.find((s) => s.key === key)?.condition ?? null,
    upsertCondition: m.upsert,
    getConditionsForVoucher: m.conds,
  };
});
vi.mock('@/server/vehicleCondition/sectionContext', () => ({ resolveSectionContext: m.ctx, loadVoucherPrefill: m.prefill }));

import { ConditionError } from '@/server/vehicleCondition/errors';
import { GET } from './route';
import { PUT } from './[sectionKey]/route';

const CID = '11111111-1111-4111-8111-111111111111';
const MA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BODY = {
  id: CID, odometerKm: 1500, energy: 'FUEL', fuelEighths: 5, batteryPct: null, remarks: '',
  gps: { status: 'DENIED' }, capturedAt: '2026-10-21T02:00:00.000Z',
  marks: [{ id: MA, view: 'LEFT', x: 0.5, y: 0.5, damageType: 'DENT', severity: 'MINOR', status: 'NEW' }],
};
const CTX = { vehicleNumber: 'SNB4821K', diagramType: 'VAN', chassisNo: null, agreementNo: 'AG-1', jobId: 'job-1', visitSeq: 2 };
const dto = (extra: Record<string, unknown> = {}) => ({
  id: CID, sectionKey: 'close', role: 'CHECK_IN', vehicleNumber: 'SNB4821K', odometerKm: 1500, energy: 'FUEL',
  fuelEighths: 5, batteryPct: null, lockedAt: null, marks: [{ ...BODY.marks[0], zone: 'Left door', note: '' }], photos: [], ...extra,
});
const BASE = {
  id: 'base-1', role: 'CHECK_OUT', diagramType: 'VAN', vehicleNumber: 'SNB4821K', agreementNo: 'AG-OTHER',
  inspectorName: 'Someone', gps: { status: 'OK', lat: 1, lng: 2, accuracyM: 3 }, odometerKm: 1200, energy: 'FUEL',
  fuelEighths: 8, batteryPct: null, lockedAt: '2026-10-20T00:00:00.000Z', marks: [],
};
const FORM = { id: 42, voucherType: 'rental-st-commercial', jobId: 'job-1', vehicleNumber: 'SNB4821K', sectionLocks: {} };

const put = (section: string, body: unknown, qs = '') =>
  PUT(
    new NextRequest(`http://x/api/mobile/voucher-forms/42/conditions/${section}${qs}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: '42', sectionKey: section }) },
  );
const get = () => GET(new NextRequest('http://x/api/mobile/voucher-forms/42/conditions'), { params: Promise.resolve({ id: '42' }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
  m.user.mockResolvedValue({ id: 'mu-1', email: 'a@b.c', fullName: 'Ahmad', role: 'ccr' });
  m.rate.mockResolvedValue({ allowed: true, remaining: 100, resetIn: 1000, justTripped: false });
  m.owner.mockResolvedValue({ form: FORM, createdByMobileUser: 'mu-1' });
  m.ctx.mockResolvedValue(CTX);
  m.baseline.mockResolvedValue(BASE);
  m.upsert.mockResolvedValue(dto());
  m.conds.mockResolvedValue([]);
  m.prefill.mockResolvedValue({ jobId: 'job-1', sections: [{ sectionKey: 'open', vehicleNumber: 'SNB4821K' }, { sectionKey: 'close', vehicleNumber: 'SNB4821K' }] });
});

describe('PUT /api/mobile/voucher-forms/[id]/conditions/[sectionKey]', () => {
  it('404 with the flag off, before auth', async () => {
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    expect((await put('close', BODY)).status).toBe(404);
    expect(m.user).not.toHaveBeenCalled();
  });

  it('401 without a mobile session', async () => {
    m.user.mockResolvedValueOnce(null);
    expect((await put('close', BODY)).status).toBe(401);
  });

  it('429 when the per-user budget is spent (keyed on the mobile user)', async () => {
    m.rate.mockResolvedValueOnce({ allowed: false, remaining: 0, resetIn: 30_000, justTripped: true });
    const res = await put('close', BODY);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(m.rate).toHaveBeenCalledWith('mobile-condition-put:mu-1', { max: 900, windowMs: 900_000 });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it('the save before a signature (?sign=1) has a budget of its own, so autosave cannot use it up', async () => {
    m.rate.mockImplementation(async (key: string) => (key.startsWith('mobile-condition-put:')
      ? { allowed: false, remaining: 0, resetIn: 30_000, justTripped: false }
      : { allowed: true, remaining: 59, resetIn: 900_000, justTripped: false }));
    expect((await put('close', BODY)).status).toBe(429);
    expect((await put('close', BODY, '?sign=1')).status).toBe(200);
    expect(m.rate).toHaveBeenLastCalledWith('mobile-condition-sign-put:mu-1', { max: 60, windowMs: 900_000 });
    expect(m.upsert).toHaveBeenCalledTimes(1);
  });

  it('404 for another CCR’s voucher when the caller is not on its job', async () => {
    m.jobAccess.mockResolvedValueOnce('NOT_ASSIGNED');
    m.owner.mockResolvedValueOnce({ form: FORM, createdByMobileUser: 'mu-2' });
    expect((await put('close', BODY)).status).toBe(404);
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it('404 for another CCR’s manual voucher even when the caller has jobs', async () => {
    m.jobAccess.mockResolvedValue('OK');
    m.owner.mockResolvedValueOnce({ form: { ...FORM, jobId: null }, createdByMobileUser: 'mu-2' });
    expect((await put('close', BODY)).status).toBe(404);
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it('a second CCR on the job saves the check under their own name', async () => {
    m.jobAccess.mockResolvedValue('OK');
    m.owner.mockResolvedValueOnce({ form: FORM, createdByMobileUser: 'mu-2' });
    expect((await put('close', BODY)).status).toBe(200);
    expect(m.jobAccess).toHaveBeenCalledWith(expect.anything(), 'job-1', expect.objectContaining({ id: 'mu-1' }));
    expect(m.upsert.mock.calls[0][0]).toEqual({ mobileUserId: 'mu-1', name: 'Ahmad', email: 'a@b.c', role: 'ccr' });
  });

  it('400 for a section without a condition, and for a malformed section key', async () => {
    const res = await put('details', BODY);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'NO_CONDITION' });
    expect((await put('Bad Key!', BODY)).status).toBe(400);
  });

  it('400 on a bad body; vehicle context in the body is rejected (strict), never used', async () => {
    expect((await put('close', { ...BODY, odometerKm: -1 })).status).toBe(400);
    expect((await put('close', { ...BODY, vehicleNumber: 'FAKE1' })).status).toBe(400);
    expect((await put('close', { ...BODY, diagramType: 'CAR' })).status).toBe(400);
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it('saves with the server-resolved context, zone labels, CHECK_IN baseline, and returns compare', async () => {
    const res = await put('close', BODY, '?visitSeq=2');
    expect(res.status).toBe(200);
    expect(m.ctx).toHaveBeenCalledWith(expect.objectContaining({ read: true }), expect.objectContaining({ id: 'rental-st-commercial' }), FORM, 'close', expect.objectContaining({ id: 'mu-1' }), 2);
    expect(m.baseline).toHaveBeenCalledWith({ vehicleNumber: 'SNB4821K', sameVoucher: { voucherId: 42, sectionKey: 'open' } });
    const [caller, voucherId, section, payload, ctx] = m.upsert.mock.calls[0];
    expect(caller).toEqual({ mobileUserId: 'mu-1', name: 'Ahmad', email: 'a@b.c', role: 'ccr' });
    expect([voucherId, section, payload.id]).toEqual([42, 'close', CID]);
    expect(ctx).toMatchObject({
      sectionCondition: { role: 'CHECK_IN', baselineFrom: 'open' }, vehicleNumber: 'SNB4821K', diagramType: 'VAN',
      agreementNo: 'AG-1', jobId: 'job-1', visitSeq: 2, baselineConditionId: 'base-1',
    });
    expect(typeof ctx.zoneOf(payload.marks[0])).toBe('string');
    const body = await res.json();
    expect(body.data.condition.id).toBe(CID);
    expect(body.data.compare).toMatchObject({ newMarks: { minor: 1, major: 0 }, kmDriven: 300, fuelShortfallEighths: 3 });
  });

  it('CHECK_OUT gets no baseline', async () => {
    m.upsert.mockResolvedValueOnce(dto({ sectionKey: 'open', role: 'CHECK_OUT' }));
    await put('open', BODY);
    expect(m.baseline).not.toHaveBeenCalled();
    expect(m.upsert.mock.calls[0][4].baselineConditionId).toBeNull();
  });

  it('422 when no vehicle is known for the section', async () => {
    m.ctx.mockResolvedValueOnce({ ...CTX, vehicleNumber: null });
    expect((await put('close', BODY)).status).toBe(422);
  });

  it('503 BUSY (retryable — the offline queue retries instead of setting the save aside)', async () => {
    m.upsert.mockRejectedValueOnce(new ConditionError('BUSY', 'busy'));
    const res = await put('close', BODY);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'BUSY' });
  });

  it('409 SECTION_LOCKED / NOT_DRAFT, 409 ID_CONFLICT with existingId', async () => {
    m.upsert.mockRejectedValueOnce(new ConditionError('SECTION_LOCKED', 'locked'));
    let res = await put('close', BODY);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SECTION_LOCKED' });
    m.upsert.mockRejectedValueOnce(new ConditionError('ID_CONFLICT', 'conflict', { existingId: 'srv-id' }));
    res = await put('close', BODY);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'ID_CONFLICT', existingId: 'srv-id' });
  });
});

describe('GET /api/mobile/voucher-forms/[id]/conditions', () => {
  it('404 flag off / foreign voucher; 401 without session', async () => {
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'false');
    expect((await get()).status).toBe(404);
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    m.user.mockResolvedValueOnce(null);
    expect((await get()).status).toBe(401);
    m.jobAccess.mockResolvedValueOnce('NOT_ASSIGNED');
    m.owner.mockResolvedValueOnce({ form: FORM, createdByMobileUser: 'mu-2' });
    expect((await get()).status).toBe(404);
  });

  it('one entry per condition section; baseline only readings + marks; compare when a condition exists', async () => {
    m.owner.mockResolvedValueOnce({ form: { ...FORM, sectionLocks: { open: 'x' } }, createdByMobileUser: 'mu-1' });
    m.conds.mockResolvedValueOnce([dto()]);
    const body = await (await get()).json();
    const [open, close] = body.data.sections;
    expect(open).toEqual({ sectionKey: 'open', role: 'CHECK_OUT', locked: true, condition: null, baseline: null, compare: null });
    expect(close).toMatchObject({ sectionKey: 'close', role: 'CHECK_IN', locked: false, condition: { id: CID } });
    expect(close.baseline).toEqual({
      id: 'base-1', role: 'CHECK_OUT', diagramType: 'VAN', odometerKm: 1200, energy: 'FUEL', fuelEighths: 8,
      batteryPct: null, lockedAt: '2026-10-20T00:00:00.000Z', marks: [],
    });
    expect(close.compare).toMatchObject({ kmDriven: 300 });
    expect(m.baseline).toHaveBeenCalledTimes(1);
  });

  it('regression: own photos come back without the staff-only originalUrl (GET and PUT)', async () => {
    const photo = {
      id: 'p1', markId: MA, kind: 'MARK', angle: null, url: '/uploads/vehicle-condition/c/mu-1/p1.jpg',
      originalUrl: '/uploads/vehicle-condition/c/mu-1/p1.orig.jpg', takenAt: null, gpsLat: null, gpsLng: null, createdAt: null,
    };
    m.conds.mockResolvedValueOnce([dto({ photos: [photo] })]);
    const got = await (await get()).json();
    m.upsert.mockResolvedValueOnce(dto({ photos: [photo] }));
    const saved = await (await put('close', BODY)).json();
    for (const out of [got.data.sections[1].condition, saved.data.condition]) {
      expect(out.photos).toHaveLength(1);
      expect(out.photos[0]).toMatchObject({ id: 'p1', url: photo.url });
      expect(out.photos[0]).not.toHaveProperty('originalUrl');
      expect(JSON.stringify(out)).not.toContain('.orig.');
    }
  });
});

describe('rental open leg: QC-passed pre-open as the baseline (plan Task 4.14)', () => {
  const PRE = {
    ...BASE, id: 'pre-1', role: 'CHECKLIST', voucherId: 900, odometerKm: 1500, fuelEighths: 5,
    marks: [{ id: 'pm1', view: 'LEFT', x: 0.2, y: 0.2, zone: 'Rear door (L)', damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'PRE_EXISTING', baselineMarkId: null, createdAt: null }],
  };
  const openDto = () => dto({ sectionKey: 'open', role: 'CHECK_OUT', marks: [] });

  it('flag off (regression): PUT open stores no baseline and never looks one up; GET open shows none', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.upsert.mockResolvedValueOnce(openDto());
    await put('open', BODY);
    expect(m.upsert.mock.calls[0][4].baselineConditionId).toBeNull();
    m.conds.mockResolvedValueOnce([openDto()]);
    const [open] = (await (await get()).json()).data.sections;
    expect(open.baseline).toBeNull();
    expect(m.preopenBaseline).not.toHaveBeenCalled();
    expect(m.baseline).toHaveBeenCalledTimes(1); // the close leg only
  });

  it('flag on: PUT open asks for the pre-open baseline of (voucher, open, plate) and stores its id', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.preopenBaseline.mockResolvedValue(PRE);
    m.upsert.mockResolvedValueOnce(openDto());
    const res = await put('open', BODY);
    expect(res.status).toBe(200);
    expect(m.preopenBaseline).toHaveBeenCalledWith({ voucherId: 42, sectionKey: 'open', plate: 'SNB4821K' });
    expect(m.upsert.mock.calls[0][4].baselineConditionId).toBe('pre-1');
    expect((await res.json()).data.compare).toMatchObject({ carriedOver: 1, kmDriven: 0 });
  });

  it('flag on: GET open returns the pre-open baseline view and a compare; the close leg is unchanged', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.preopenBaseline.mockResolvedValue(PRE);
    m.conds.mockResolvedValueOnce([openDto(), dto()]);
    const [open, close] = (await (await get()).json()).data.sections;
    expect(open.baseline).toMatchObject({ id: 'pre-1', role: 'CHECKLIST', marks: [{ id: 'pm1', status: 'PRE_EXISTING' }] });
    expect(open.compare).toMatchObject({ carriedOver: 1, newMarks: { minor: 0, major: 0 } });
    expect(close.baseline).toMatchObject({ id: 'base-1' });
    expect(m.preopenBaseline).toHaveBeenCalledTimes(1);
    expect(m.preopenBaseline).toHaveBeenCalledWith({ voucherId: 42, sectionKey: 'open', plate: 'SNB4821K' });
  });

  it('flag on, exchange replacement hand-out (E6): no pre-open baseline', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.owner.mockResolvedValue({ form: { ...FORM, voucherType: 'exchange-commercial' }, createdByMobileUser: 'mu-1' });
    m.upsert.mockResolvedValueOnce(dto({ sectionKey: 'repl-out', role: 'CHECK_OUT' }));
    await put('repl-out', BODY);
    expect(m.preopenBaseline).not.toHaveBeenCalled();
    expect(m.upsert.mock.calls[0][4].baselineConditionId).toBeNull();
  });
});

describe('a voucher saved on an old form (removed template)', () => {
  const OLD = { ...FORM, voucherType: 'ccr-st-rental-commercial' };
  beforeEach(() => m.owner.mockResolvedValue({ form: OLD, createdByMobileUser: 'mu-1' }));

  it('PUT → 409 FORM_RETIRED, nothing saved', async () => {
    const res = await put('close', BODY);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'FORM_RETIRED' });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it('GET → no condition sections, no throw', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ sections: [] });
    expect(m.conds).not.toHaveBeenCalled();
  });
});
