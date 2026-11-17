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
  it('adds the PDF to the voucher’s job, replacing what the job holds of THIS voucher’s issued PDFs only', async () => {
    await attachVoucherPdfToJob(voucher());
    expect(m.replace).toHaveBeenCalledWith('job-1', NEW, expect.any(Function));
    const replaced = m.replace.mock.calls[0][2] as (url: string) => boolean;
    expect(replaced(OLD)).toBe(true);
    expect(replaced('/uploads/voucher-forms/7/99999999-2222-3333-4444-555555555555.pdf')).toBe(true);
    expect(replaced('/uploads/voucher-forms/8/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf')).toBe(false);
    expect(replaced('/api/uploads/photo-1')).toBe(false);
    expect(replaced('/uploads/voucher-forms/7/../../secret.pdf')).toBe(false);
  });

  it('no job or no PDF: does nothing', async () => {
    await attachVoucherPdfToJob(voucher({ jobId: null }));
    await attachVoucherPdfToJob(voucher({ pdfUrl: null }));
    expect(m.replace).not.toHaveBeenCalled();
  });

  it('never throws; logs a missing job or a failure', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.replace.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('db down'));
    await expect(attachVoucherPdfToJob(voucher())).resolves.toBeUndefined();
    await expect(attachVoucherPdfToJob(voucher())).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});
