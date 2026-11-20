import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getVoucherFormWithOwner, callerJobAccess, getReadPool } = vi.hoisted(() => ({
  getVoucherFormWithOwner: vi.fn(), callerJobAccess: vi.fn(), getReadPool: vi.fn(),
}));
vi.mock('./store', () => ({ getVoucherFormWithOwner }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess }));
vi.mock('@/lib/db', () => ({ getReadPool }));

import { getVoucherFormForCaller, voucherCallerOf } from './access';

const bala = { id: 'mu-b', email: 'bala@x.sg', fullName: 'Bala', role: 'ccr' };
const voucher = (jobId: string | null) => ({ form: { id: 7, jobId }, createdByMobileUser: 'mu-a', signaturesText: '[]' });

beforeEach(() => {
  vi.clearAllMocks();
  getReadPool.mockResolvedValue({ request: () => ({}) });
});

describe('getVoucherFormForCaller', () => {
  it('answers null for a voucher that does not exist', async () => {
    getVoucherFormWithOwner.mockResolvedValue(null);
    expect(await getVoucherFormForCaller(7, bala)).toBeNull();
  });

  it('gives the CCR who started it the voucher without touching the job', async () => {
    getVoucherFormWithOwner.mockResolvedValue(voucher('job-1'));
    expect(await getVoucherFormForCaller(7, { ...bala, id: 'mu-a' })).toEqual(voucher('job-1'));
    expect(getReadPool).not.toHaveBeenCalled();
  });

  it('gives a second CCR on the job the voucher', async () => {
    getVoucherFormWithOwner.mockResolvedValue(voucher('job-1'));
    callerJobAccess.mockResolvedValue('OK');
    expect(await getVoucherFormForCaller(7, bala)).toEqual(voucher('job-1'));
    expect(callerJobAccess).toHaveBeenCalledWith(expect.anything(), 'job-1', bala);
  });

  it('answers null for a CCR who is not on the job', async () => {
    getVoucherFormWithOwner.mockResolvedValue(voucher('job-1'));
    callerJobAccess.mockResolvedValue('NOT_ASSIGNED');
    expect(await getVoucherFormForCaller(7, bala)).toBeNull();
  });

  it('answers null for another CCR on a manual voucher', async () => {
    getVoucherFormWithOwner.mockResolvedValue(voucher(null));
    expect(await getVoucherFormForCaller(7, bala)).toBeNull();
    expect(callerJobAccess).not.toHaveBeenCalled();
  });
});

describe('voucherCallerOf', () => {
  it('carries the identity the job rule matches on', () => {
    expect(voucherCallerOf(bala)).toEqual({ mobileUserId: 'mu-b', name: 'Bala', email: 'bala@x.sg', role: 'ccr' });
    expect(voucherCallerOf({ id: 'mu-c', email: 'c@x.sg', fullName: null }).name).toBe('c@x.sg');
  });
});
