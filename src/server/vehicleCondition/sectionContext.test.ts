import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';

const m = vi.hoisted(() => ({
  access: vi.fn(), job: vi.fn(), fleet: vi.fn(), agreements: vi.fn(), readings: vi.fn(),
}));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.access }));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: m.readings }));
vi.mock('./prefillQueries', () => ({ loadPrefillJob: m.job, loadFleetInfo: m.fleet, loadAgreements: m.agreements }));

import { resolveSectionContext } from './sectionContext';

const POOL = { request: vi.fn() } as never;
const USER = { id: 'mu-1', email: 'a@b.c', fullName: 'Ahmad', role: 'ccr' };
const swop = getVoucherTemplate('swop-commercial');
const VOUCHER = { jobId: 'job-1', vehicleNumber: 'SNB4821K' };

beforeEach(() => {
  vi.clearAllMocks();
  m.access.mockResolvedValue('OK');
  m.job.mockResolvedValue({ vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace', replacementVehicle: 'SLR1111A', replacementVehicleModel: 'NV200', userEmail: null });
  m.fleet.mockResolvedValue(new Map([['SLR1111A', { vehicleType: 'VAN', model: 'NV200' }]]));
  m.agreements.mockResolvedValue(new Map([['SLR1111A', { agreementNo: 'AG-9', customerEmail: null }]]));
});

describe('resolveSectionContext', () => {
  it('replacement section → the replacement plate, its diagram + agreement, job + visit; no readings query', async () => {
    const ctx = await resolveSectionContext(POOL, swop, VOUCHER, 'replacement-vehicle', USER, 3);
    expect(ctx).toEqual({ vehicleNumber: 'SLR1111A', diagramType: 'VAN', chassisNo: null, agreementNo: 'AG-9', jobId: 'job-1', visitSeq: 3 });
    expect(m.readings).not.toHaveBeenCalled();
  });

  it('caller no longer on the job → manual voucher: own plate, no agreement, no job/visit', async () => {
    m.access.mockResolvedValue('FORBIDDEN');
    const ctx = await resolveSectionContext(POOL, swop, VOUCHER, 'customer-vehicle', USER, 3);
    expect(ctx).toMatchObject({ vehicleNumber: 'SNB4821K', agreementNo: null, jobId: null, visitSeq: null });
    expect(m.job).not.toHaveBeenCalled();
    expect(m.agreements).not.toHaveBeenCalled();
  });

  it('null for a section without a condition hook', async () => {
    expect(await resolveSectionContext(POOL, swop, VOUCHER, 'header', USER)).toBeNull();
    expect(m.access).not.toHaveBeenCalled();
  });

  it('regression: a manual voucher started without a plate uses the plate typed into the form', async () => {
    const rental = getVoucherTemplate('ccr-st-rental-commercial');
    m.fleet.mockResolvedValue(new Map());
    const manual = { jobId: null, vehicleNumber: null, formData: { 'open.vehicleRegNo': ' sgx1234b ' } };
    // The close leg's own field is blank → the open leg's typed plate (both PRIMARY).
    for (const key of ['open', 'close']) {
      expect(await resolveSectionContext(POOL, rental, manual, key, USER)).toMatchObject({
        vehicleNumber: 'sgx1234b', agreementNo: null, jobId: null,
      });
    }
    expect(m.fleet).toHaveBeenCalledWith(POOL, ['SGX1234B']);
    // Nothing typed and no plate anywhere → still no vehicle.
    expect(await resolveSectionContext(POOL, rental, { jobId: null, vehicleNumber: null, formData: {} }, 'open', USER))
      .toMatchObject({ vehicleNumber: null });
  });

  it('typed plates never override the job or the voucher row', async () => {
    const ctx = await resolveSectionContext(POOL, swop, { ...VOUCHER, formData: { 'customer-vehicle.regNo': 'TYPED1A', 'replacement-vehicle.regNo': 'TYPED2B' } }, 'replacement-vehicle', USER);
    expect(ctx).toMatchObject({ vehicleNumber: 'SLR1111A' });
    m.access.mockResolvedValue('NOT_ASSIGNED');
    const manualSwop = await resolveSectionContext(POOL, swop, { jobId: 'job-1', vehicleNumber: 'SNB4821K', formData: { 'customer-vehicle.regNo': 'TYPED1A', 'replacement-vehicle.regNo': 'TYPED2B' } }, 'customer-vehicle', USER);
    expect(manualSwop).toMatchObject({ vehicleNumber: 'SNB4821K' });
    // A replacement leg with no job: only its own typed field names it.
    const repl = await resolveSectionContext(POOL, swop, { jobId: null, vehicleNumber: 'SNB4821K', formData: { 'replacement-vehicle.regNo': 'TYPED2B' } }, 'replacement-vehicle', USER);
    expect(repl).toMatchObject({ vehicleNumber: 'TYPED2B' });
  });
});

