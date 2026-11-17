import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('@/server/detailingPhotos', () => ({ replaceDetailingJobPhotoUrl: m.replace }));

import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { attachVoucherPdfToJob } from './attach';

const NEW = '/uploads/voucher-forms/7/11111111-2222-3333-4444-555555555555.pdf';
const OLD = '/uploads/voucher-forms/7/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf';
const voucher = (over: Partial<VehicleVoucherForm> = {}) =>
  ({ id: 7, voucherNo: 'VF-000007', jobId: 'job-1', pdfUrl: NEW, ...over }) as VehicleVoucherForm;

beforeEach(() => {
  vi.clearAllMocks();
  m.replace.mockResolvedValue(true);
});

describe('attachVoucherPdfToJob', () => {
  it('first issue: adds the PDF, removes nothing', async () => {
    await attachVoucherPdfToJob(voucher());
    expect(m.replace).toHaveBeenCalledWith('job-1', NEW, null);
  });

  it('a later issue replaces this voucher\'s previous PDF', async () => {
    await attachVoucherPdfToJob(voucher(), OLD);
    expect(m.replace).toHaveBeenCalledWith('job-1', NEW, OLD);
  });

  it('never removes anything that is not this voucher\'s issued PDF', async () => {
    await attachVoucherPdfToJob(voucher(), '/uploads/voucher-forms/8/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf');
    await attachVoucherPdfToJob(voucher(), '/api/uploads/photo-1');
    await attachVoucherPdfToJob(voucher(), NEW);
    expect(m.replace.mock.calls.map((c) => c[2])).toEqual([null, null, null]);
  });

  it('no job or no PDF: does nothing', async () => {
    await attachVoucherPdfToJob(voucher({ jobId: null }), OLD);
    await attachVoucherPdfToJob(voucher({ pdfUrl: null }), OLD);
    expect(m.replace).not.toHaveBeenCalled();
  });

  it('never throws; logs a missing job or a failure', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.replace.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('db down'));
    await expect(attachVoucherPdfToJob(voucher(), OLD)).resolves.toBeUndefined();
    await expect(attachVoucherPdfToJob(voucher(), OLD)).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});
