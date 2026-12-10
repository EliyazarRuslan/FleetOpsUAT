import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';

const m = vi.hoisted(() => ({
  access: vi.fn(), job: vi.fn(), fleet: vi.fn(), agreements: vi.fn(), readings: vi.fn(), signed: vi.fn(),
}));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.access }));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: m.readings }));
vi.mock('./prefillQueries', () => ({ loadPrefillJob: m.job, loadFleetInfo: m.fleet, loadAgreements: m.agreements, loadSignedStagePlates: m.signed }));

import { resolveSectionContext } from './sectionContext';

const POOL = { request: vi.fn() } as never;
const USER = { id: 'mu-1', email: 'a@b.c', fullName: 'Ahmad', role: 'ccr' };
const exchange = getVoucherTemplate('exchange-commercial');
const VOUCHER = { jobId: 'job-1', vehicleNumber: 'SNB4821K' };

beforeEach(() => {
  vi.clearAllMocks();
  m.access.mockResolvedValue('OK');
  m.signed.mockResolvedValue(new Map());
  m.job.mockResolvedValue({ vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: 'SLR1111A', replacementVehicleModel: 'NV200', userEmail: null });
  m.fleet.mockResolvedValue(new Map([['SLR1111A', { vehicleType: 'VAN', model: 'NV200' }]]));
  m.agreements.mockResolvedValue(new Map([['SLR1111A', { agreementNo: 'AG-9', customerEmail: null }]]));
});

describe('resolveSectionContext', () => {
  it('replacement section → the replacement plate, its diagram + agreement, job + visit; no readings query', async () => {
    const ctx = await resolveSectionContext(POOL, exchange, VOUCHER, 'repl-out', USER, 3);
    expect(ctx).toEqual({ vehicleNumber: 'SLR1111A', diagramType: 'VAN', chassisNo: null, agreementNo: 'AG-9', jobId: 'job-1', visitSeq: 3 });
    expect(m.readings).not.toHaveBeenCalled();
  });

  it('caller no longer on the job → manual voucher: own plate, no agreement, no job/visit', async () => {
    m.access.mockResolvedValue('FORBIDDEN');
    const ctx = await resolveSectionContext(POOL, exchange, VOUCHER, 'cust-in', USER, 3);
    expect(ctx).toMatchObject({ vehicleNumber: 'SNB4821K', agreementNo: null, jobId: null, visitSeq: null });
    expect(m.job).not.toHaveBeenCalled();
    expect(m.agreements).not.toHaveBeenCalled();
  });

  it('null for a section without a condition hook', async () => {
    expect(await resolveSectionContext(POOL, exchange, VOUCHER, 'details', USER)).toBeNull();
    expect(m.access).not.toHaveBeenCalled();
  });

  it('regression: a manual voucher started without a plate uses the plate typed into the form', async () => {
    m.fleet.mockResolvedValue(new Map());
    const manual = { jobId: null, vehicleNumber: null, formData: { 'cust-in.regNo': ' sgx1234b ' } };
    // The check-out stage has no plate field → the check-in stage's typed plate (both PRIMARY).
    for (const key of ['cust-in', 'cust-out']) {
      expect(await resolveSectionContext(POOL, exchange, manual, key, USER)).toMatchObject({
        vehicleNumber: 'sgx1234b', agreementNo: null, jobId: null,
      });
    }
    expect(m.fleet).toHaveBeenCalledWith(POOL, ['SGX1234B']);
    // Nothing typed and no plate anywhere → still no vehicle.
    expect(await resolveSectionContext(POOL, exchange, { jobId: null, vehicleNumber: null, formData: {} }, 'cust-in', USER))
      .toMatchObject({ vehicleNumber: null });
  });

  it('rental: the plate typed in details serves open and close', async () => {
    m.fleet.mockResolvedValue(new Map());
    const rental = getVoucherTemplate('rental-st-passenger');
    const manual = { jobId: null, vehicleNumber: null, formData: { 'details.vehicleRegNo': ' sgx1234a ' } };
    for (const key of ['open', 'close']) {
      expect(await resolveSectionContext(POOL, rental, manual, key, USER)).toMatchObject({ vehicleNumber: 'sgx1234a', jobId: null });
    }
  });

  it('exchange: a typed replacement plate serves repl-in; the customer plate never does', async () => {
    m.access.mockResolvedValue('FORBIDDEN');
    const base = { jobId: null, vehicleNumber: null };
    expect(await resolveSectionContext(POOL, exchange, { ...base, formData: { 'cust-in.regNo': 'SAA1A', 'repl-out.regNo': 'SBB2B' } }, 'repl-in', USER))
      .toMatchObject({ vehicleNumber: 'SBB2B' });
    expect(await resolveSectionContext(POOL, exchange, { ...base, formData: { 'cust-in.regNo': 'SAA1A' } }, 'repl-in', USER))
      .toMatchObject({ vehicleNumber: null });
  });

  it('typed plates never override the job or the voucher row', async () => {
    const ctx = await resolveSectionContext(POOL, exchange, { ...VOUCHER, formData: { 'cust-in.regNo': 'TYPED1A', 'repl-out.regNo': 'TYPED2B' } }, 'repl-out', USER);
    expect(ctx).toMatchObject({ vehicleNumber: 'SLR1111A' });
    m.access.mockResolvedValue('NOT_ASSIGNED');
    const manualExchange = await resolveSectionContext(POOL, exchange, { jobId: 'job-1', vehicleNumber: 'SNB4821K', formData: { 'cust-in.regNo': 'TYPED1A', 'repl-out.regNo': 'TYPED2B' } }, 'cust-in', USER);
    expect(manualExchange).toMatchObject({ vehicleNumber: 'SNB4821K' });
    // A replacement leg with no job: only its own typed field names it.
    const repl = await resolveSectionContext(POOL, exchange, { jobId: null, vehicleNumber: 'SNB4821K', formData: { 'repl-out.regNo': 'TYPED2B' } }, 'repl-out', USER);
    expect(repl).toMatchObject({ vehicleNumber: 'TYPED2B' });
  });

  it('the replacement coming back is the one this voucher handed over, after the job has released it', async () => {
    // The office returned the replacement on the job: the job no longer names one.
    m.job.mockResolvedValue({ vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: null, replacementVehicleModel: null, userEmail: null });
    m.signed.mockResolvedValue(new Map([['repl-out', 'SLR1111A']]));
    const ctx = await resolveSectionContext(POOL, exchange, { ...VOUCHER, id: 42 }, 'repl-in', USER);
    expect(ctx).toMatchObject({ vehicleNumber: 'SLR1111A', diagramType: 'VAN', jobId: 'job-1' });
    expect(m.signed).toHaveBeenCalledWith(POOL, 42);
    expect(m.fleet.mock.calls[0][1]).toContain('SLR1111A');
  });

  it('with the hand-over unsigned and no replacement on the job, the stage has no vehicle', async () => {
    m.job.mockResolvedValue({ vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: null, replacementVehicleModel: null, userEmail: null });
    expect(await resolveSectionContext(POOL, exchange, { ...VOUCHER, id: 42 }, 'repl-in', USER)).toMatchObject({ vehicleNumber: null });
  });

  it('a voucher reference without an id never reads signed stages', async () => {
    await resolveSectionContext(POOL, exchange, VOUCHER, 'repl-in', USER);
    expect(m.signed).not.toHaveBeenCalled();
  });
});

describe('resolveSectionContext — a one-leg Close of another car (C1)', () => {
  it('the car coming back (the voucher’s own plate) beats the job’s car going out', async () => {
    m.fleet.mockResolvedValue(new Map([['SNB2222B', { vehicleType: 'SEDAN', model: 'Corolla Altis' }], ['SNB4821K', { vehicleType: 'VAN', model: 'Hiace' }]]));
    m.agreements.mockResolvedValue(new Map([['SNB2222B', { agreementNo: 'AG-BACK', customerEmail: null }], ['SNB4821K', { agreementNo: 'AG-OUT', customerEmail: null }]]));
    const closeLeg = getVoucherTemplate('rental-st-close-passenger');
    const ctx = await resolveSectionContext(POOL, closeLeg, { jobId: 'job-1', vehicleNumber: 'SNB2222B' }, 'close', USER, 2);
    expect(ctx).toMatchObject({ vehicleNumber: 'SNB2222B', diagramType: 'CAR', agreementNo: 'AG-BACK', jobId: 'job-1' });
  });
});
