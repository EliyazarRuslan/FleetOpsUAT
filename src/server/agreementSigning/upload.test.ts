import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { sql } from '@/lib/db';
import { makeScanPdf } from '../../../tests/fixtures/agreementSigning/makeScanPdf';
import { SigningError } from './types';
import { startSigningForUpload, signingTilesForJob } from './upload';

const store = vi.hoisted(() => ({
  getActiveForJob: vi.fn(), getHistoryForJob: vi.fn(), createPlacing: vi.fn(),
}));
vi.mock('./store', () => store);

function poolFor(job: object) {
  const request = { input: vi.fn().mockReturnThis(), query: vi.fn().mockResolvedValue({ recordset: [job] }) };
  return { request: () => request } as unknown as sql.ConnectionPool;
}

const open = poolFor({ job_type: 'Open Rental' });
const input = { jobId: 'job', photoId: 'photo', url: '/api/uploads/photo', filename: 'test.pdf', actor: '7' };
beforeEach(() => {
  vi.clearAllMocks();
  store.createPlacing.mockResolvedValue({ id: 'sig' });
  store.getActiveForJob.mockResolvedValue(null);
  store.getHistoryForJob.mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe('startSigningForUpload', () => {
  it('binds the job id and records the original hash, page count, filename and uploader', async () => {
    const bytes = await makeScanPdf({ pages: 2 });
    const pool = poolFor({ workshop_scopes: '[{"workshop":"Open-Close Rental"}]' });
    expect(await startSigningForUpload(pool, { ...input, bytes })).toEqual({ id: 'sig' });
    expect(pool.request().input).toHaveBeenCalledWith('jobId', input.jobId);
    expect(store.createPlacing).toHaveBeenCalledWith(pool, {
      jobId: 'job', originalPhotoId: 'photo', originalUrl: input.url, createdBy: '7',
      originalSha256: createHash('sha256').update(bytes).digest('hex'), pageCount: 2, filename: 'test.pdf',
    });
  });

  it.each([
    { job_type: 'Workshop' },
    { job_scope: 'Rental', time_slot: 'CLOSE_RENTAL' },
    { job_type: 'Close Rental', time_slot: 'CLOSE_RENTAL', job_scope: 'Close Rental',
      workshop_scopes: '[{"scope":"Close Rental"}]' },
  ])('rejects a non-handover job %j', async job => {
    const result = await startSigningForUpload(poolFor(job), { ...input, bytes: await makeScanPdf() });
    expect(result).toMatchObject({ error: { code: 'AGREEMENT_SIGN_NOT_OPEN_RENTAL' } });
    expect(store.createPlacing).not.toHaveBeenCalled();
  });

  it('returns active conflicts on both the preflight and unique-index race', async () => {
    const data = { ...input, bytes: await makeScanPdf() };
    const conflict = { error: { code: 'AGREEMENT_SIGN_ACTIVE_EXISTS' } };
    store.getActiveForJob.mockResolvedValueOnce({ id: 'other' });
    expect(await startSigningForUpload(open, data)).toMatchObject(conflict);
    expect(store.createPlacing).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    store.createPlacing.mockRejectedValueOnce(new SigningError('AGREEMENT_SIGN_ACTIVE_EXISTS'));
    expect(await startSigningForUpload(open, data)).toMatchObject(conflict);
  });

  it('accepts exactly 9 MB and refuses one byte more before inspecting', async () => {
    const limit = 9 * 1024 * 1024;
    const bytes = Buffer.alloc(limit, 32);
    bytes.set(await makeScanPdf());
    expect(await startSigningForUpload(open, { ...input, bytes })).toEqual({ id: 'sig' });
    expect(await startSigningForUpload(open, { ...input, bytes: Buffer.alloc(limit + 1) }))
      .toMatchObject({ error: { code: 'AGREEMENT_SIGN_TOO_LARGE' } });
    expect(store.createPlacing).toHaveBeenCalledTimes(1);
  });

  it('prefixes inspection errors and preserves the message', async () => {
    expect(await startSigningForUpload(open, { ...input, bytes: Buffer.from('invalid') })).toEqual({
      error: { code: 'AGREEMENT_SIGN_NOT_PDF', message: 'This file is not a PDF.' },
    });
    expect(store.createPlacing).not.toHaveBeenCalled();
  });

  it('logs and sanitizes unexpected signing failures', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('internal details');
    store.createPlacing.mockRejectedValueOnce(failure);
    const result = await startSigningForUpload(open, { ...input, bytes: await makeScanPdf() });
    expect(result).toMatchObject({ error: { code: 'AGREEMENT_SIGN_FAILED' } });
    expect(JSON.stringify(result)).not.toContain(failure.message);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[agreement-signing]'), failure);
  });
});

describe('signingTilesForJob', () => {
  it.each([
    [{ scope: 'Open Rental' }, false],
    [{ scope: 'OPEN/CLOSE JOB' }, false],
    [{ scope: 'Open Rental', completed: true }, true],
    [{ scope: 'Open Rental', unsuccessful: true }, true],
    [{ scope: 'Open Rental', deliveredAt: '2026-01-01' }, false],
    [{ scope: 'Close Rental' }, true],
  ] as const)('counts only still-open handover visits %j', async (pair, noOpenVisit) => {
    store.getActiveForJob.mockResolvedValue({ id: 'sig', status: 'awaiting', originalPhotoId: 'photo' });
    const pool = poolFor({ workshop_scopes: JSON.stringify([pair]), status: 'IN_PROGRESS' });
    expect(await signingTilesForJob(pool, input.jobId)).toMatchObject([{ noOpenVisit, jobFailed: false }]);
  });
});

it('counts a live rental lane without pairs as an open visit', async () => {
  store.getActiveForJob.mockResolvedValue({ id: 'sig', status: 'awaiting', originalPhotoId: 'photo' });
  const pool = poolFor({ time_slot: 'OPEN_RENTAL', job_scope: 'Rental', status: 'IN_PROGRESS' });
  expect(await signingTilesForJob(pool, input.jobId)).toMatchObject([{ noOpenVisit: false }]);
});
