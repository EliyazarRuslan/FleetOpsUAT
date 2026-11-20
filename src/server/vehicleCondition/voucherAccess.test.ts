import { describe, expect, it, vi } from 'vitest';

const { callerJobAccess } = vi.hoisted(() => ({ callerJobAccess: vi.fn() }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess }));

import { callerMayUseVoucher, callerIdOf } from './voucherAccess';

const exec = () => ({}) as never;
const second = { mobileUserId: 'mu-b', name: 'Bala', email: 'bala@x.sg', role: 'ccr' };

describe('callerMayUseVoucher', () => {
  it('lets the CCR who started the voucher in without asking about the job', async () => {
    callerJobAccess.mockReset();
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: 'mu-a', job_id: 'job-1' }, 'mu-a')).toBe(true);
    expect(callerJobAccess).not.toHaveBeenCalled();
  });

  it('lets another CCR in when the voucher has a job they are on', async () => {
    callerJobAccess.mockReset().mockResolvedValue('OK');
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: 'mu-a', job_id: 'job-1' }, second)).toBe(true);
    expect(callerJobAccess).toHaveBeenCalledWith(
      expect.anything(), 'job-1', { id: 'mu-b', email: 'bala@x.sg', fullName: 'Bala', role: 'ccr' },
    );
  });

  it.each(['NOT_ASSIGNED', 'NOT_FOUND'])('keeps another CCR out when the job answers %s', async (access) => {
    callerJobAccess.mockReset().mockResolvedValue(access);
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: 'mu-a', job_id: 'job-1' }, second)).toBe(false);
  });

  it('keeps a manual voucher (no job) to the CCR who started it', async () => {
    callerJobAccess.mockReset().mockResolvedValue('OK');
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: 'mu-a', job_id: null }, second)).toBe(false);
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: 'mu-a', job_id: '  ' }, second)).toBe(false);
    expect(callerJobAccess).not.toHaveBeenCalled();
  });

  it('never grants job access to a bare user id (no identity to match the job against)', async () => {
    callerJobAccess.mockReset().mockResolvedValue('OK');
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: 'mu-a', job_id: 'job-1' }, 'mu-b')).toBe(false);
    expect(callerJobAccess).not.toHaveBeenCalled();
  });

  it('refuses an empty caller id even on an ownerless row', async () => {
    expect(await callerMayUseVoucher(exec, { created_by_mobile_user: null, job_id: null }, '')).toBe(false);
  });

  it('reads the id from either caller form', () => {
    expect(callerIdOf('mu-a')).toBe('mu-a');
    expect(callerIdOf(second)).toBe('mu-b');
  });
});
