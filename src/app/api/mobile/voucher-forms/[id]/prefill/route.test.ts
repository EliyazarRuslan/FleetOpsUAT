import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(), getReadPool: vi.fn(), getVoucherFormWithOwner: vi.fn(),
  listLatestReadings: vi.fn(), loadPrefillJob: vi.fn(), loadFleetInfo: vi.fn(), loadAgreements: vi.fn(),
  callerJobAccess: vi.fn(), findTemplate: vi.fn(), loadLastOdometers: vi.fn(),
}));
vi.mock('@/server/vehicleCondition/lastOdometer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vehicleCondition/lastOdometer')>()),
  loadLastOdometers: m.loadLastOdometers,
}));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ getVoucherFormWithOwner: m.getVoucherFormWithOwner, findTemplate: m.findTemplate }));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: m.listLatestReadings }));
vi.mock('@/server/vehicleCondition/prefillQueries', () => ({
  loadPrefillJob: m.loadPrefillJob, loadFleetInfo: m.loadFleetInfo, loadAgreements: m.loadAgreements,
  loadSignedStagePlates: vi.fn(async () => new Map()),
}));

import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { GET } from './route';

const params = (id = '42') => ({ params: Promise.resolve({ id }) });
const req = (qs = '') => new NextRequest(`http://localhost/api/mobile/voucher-forms/42/prefill${qs}`);
const FORM = { id: 42, voucherType: 'exchange-commercial', jobId: 'job-1', vehicleNumber: 'SNB4821K' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' });
  m.getReadPool.mockResolvedValue({ pool: true });
  m.callerJobAccess.mockResolvedValue('OK');
  m.findTemplate.mockImplementation((id: string) => findVoucherTemplate(id));
  m.getVoucherFormWithOwner.mockResolvedValue({ form: FORM, createdByMobileUser: 'mu-1' });
  m.loadPrefillJob.mockResolvedValue({
    vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: 'GBL1234A', replacementVehicleModel: 'NV200', userEmail: 'bad',
  });
  m.listLatestReadings.mockResolvedValue([
    { role: 'REPLACEMENT', checkpoint: 'HANDOVER', visitSeq: null, odometer: 4100, energy: 'FUEL', fuelEighths: 8, batteryPct: null, capturedAt: '2026-10-20T02:00:00.000Z' },
  ]);
  m.loadFleetInfo.mockResolvedValue(new Map([['SNB4821K', { vehicleType: 'VAN', model: null }]]));
  m.loadAgreements.mockResolvedValue(new Map([['SNB4821K', { agreementNo: 'AG-1', customerEmail: 'ops@acme.com' }]]));
  m.loadLastOdometers.mockResolvedValue(new Map());
});
afterEach(() => vi.unstubAllEnvs());

describe('GET voucher prefill', () => {
  it('401 / 400 on auth and bad ids', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    expect((await GET(req(), params())).status).toBe(401);
    expect((await GET(req(), params('abc'))).status).toBe(400);
    expect((await GET(req('?visitSeq=-1'), params())).status).toBe(400);
  });

  it('404 for a missing or foreign voucher', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce(null);
    expect((await GET(req(), params())).status).toBe(404);
    m.callerJobAccess.mockResolvedValueOnce('NOT_ASSIGNED');
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: FORM, createdByMobileUser: 'mu-2' });
    expect((await GET(req(), params())).status).toBe(404);
    expect(m.loadPrefillJob).not.toHaveBeenCalled();
  });

  it('empty and disabled when the flag is off', async () => {
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    const body = await (await GET(req(), params())).json();
    expect(body.data).toEqual({ enabled: false, sections: [] });
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('returns per-section prefill with one query per concern', async () => {
    const res = await GET(req('?visitSeq=2'), params());
    expect(res.status).toBe(200);
    const { sections } = (await res.json()).data;
    expect(sections.map((x: { sectionKey: string }) => x.sectionKey)).toEqual(['cust-in', 'cust-out', 'repl-out', 'repl-in']);
    expect(sections[0]).toMatchObject({
      sectionKey: 'cust-in', vehicleNumber: 'SNB4821K', diagramType: 'VAN', agreementNo: 'AG-1',
      customerEmail: 'ops@acme.com', readings: null,
    });
    expect(sections[2]).toMatchObject({
      sectionKey: 'repl-out', vehicleNumber: 'GBL1234A', vehicleModel: 'NV200', agreementNo: null,
      readings: { checkpoint: 'HANDOVER', odometer: 4100 },
    });
    expect(m.listLatestReadings).toHaveBeenCalledWith({ pool: true }, 'job-1', 2);
    expect(m.loadFleetInfo).toHaveBeenCalledTimes(1);
    expect(m.loadFleetInfo).toHaveBeenCalledWith({ pool: true }, ['SNB4821K', 'GBL1234A']);
    expect(m.loadAgreements).toHaveBeenCalledTimes(1);
  });

  it.each(['NOT_ASSIGNED', 'NOT_FOUND'])('job access %s: treated as a manual voucher', async (access) => {
    m.callerJobAccess.mockResolvedValueOnce(access);
    const res = await GET(req(), params());
    expect(res.status).toBe(200);
    const { sections } = (await res.json()).data;
    expect(m.callerJobAccess).toHaveBeenCalledWith({ pool: true }, 'job-1', expect.objectContaining({ id: 'mu-1' }));
    expect(m.loadPrefillJob).not.toHaveBeenCalled();
    expect(m.listLatestReadings).not.toHaveBeenCalled();
    expect(m.loadAgreements).not.toHaveBeenCalled();
    expect(sections[0]).toMatchObject({ vehicleNumber: 'SNB4821K', agreementNo: null, customerEmail: null, readings: null });
    expect(sections[2]).toMatchObject({ vehicleNumber: null, customerEmail: null, readings: null });
  });

  it('manual voucher (no job) gets no agreement or customer email', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: { ...FORM, jobId: null }, createdByMobileUser: 'mu-1' });
    const { sections } = (await (await GET(req(), params())).json()).data;
    expect(sections[0]).toMatchObject({ vehicleNumber: 'SNB4821K', agreementNo: null, customerEmail: null });
    expect(m.callerJobAccess).not.toHaveBeenCalled();
    expect(m.loadAgreements).not.toHaveBeenCalled();
  });

  it('no agreement → null agreement and email', async () => {
    m.loadAgreements.mockResolvedValueOnce(new Map());
    const { sections } = (await (await GET(req(), params())).json()).data;
    expect(sections[0]).toMatchObject({ agreementNo: null, customerEmail: null });
  });

  it('500 and logs on failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.loadAgreements.mockRejectedValueOnce(new Error('boom'));
    expect((await GET(req(), params())).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('a voucher saved on an old form has no condition sections', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: { ...FORM, voucherType: 'swop-commercial' }, createdByMobileUser: 'mu-1' });
    const res = await GET(req(), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ enabled: true, sections: [] });
    expect(m.loadPrefillJob).not.toHaveBeenCalled();
  });

  it('a check-out section carries the vehicle’s last odometer; a check-in never does', async () => {
    m.loadLastOdometers.mockResolvedValueOnce(new Map([
      ['SNB4821K', { odometerKm: 41200, capturedAt: '2026-11-12T02:00:00.000Z' }],
      ['GBL1234A', { odometerKm: 9000, capturedAt: '2026-11-10T02:00:00.000Z' }],
    ]));
    const body = await (await GET(req(), params())).json();
    const sections = body.data.sections as { role: string; lastOdometer: unknown }[];
    expect(sections.filter((s) => s.role !== 'CHECK_IN').every((s) => s.lastOdometer !== null)).toBe(true);
    expect(sections.filter((s) => s.role === 'CHECK_IN').every((s) => s.lastOdometer === null)).toBe(true);
    expect(sections.some((s) => s.role === 'CHECK_IN')).toBe(true);
  });
});
