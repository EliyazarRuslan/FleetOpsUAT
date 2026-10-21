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
});
