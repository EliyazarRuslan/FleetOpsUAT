import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  AuthError, conflict, h, params, resetHarness, signingRow,
} from '@/server/agreementSigning/testing/routeHarness';

const r = vi.hoisted(() => ({
  checkJobEligible: vi.fn(), validateSigningPdf: vi.fn(),
  jobPlate: vi.fn(), storeJobPdf: vi.fn(), attachToJob: vi.fn(), logActionAudit: vi.fn(),
}));

vi.mock('@/lib/auth', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('auth'));
vi.mock('@/server/accessControl', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('access'));
vi.mock('@/lib/db', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('db'));
vi.mock('@/server/agreementSigning/schema', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('schema'));
vi.mock('@/server/agreementSigning/store', async () => (await import('@/server/agreementSigning/testing/routeHarness')).harnessModule('store'));
vi.mock('@/server/agreementSigning/upload', () => ({
  MAX_SIGNING_BYTES: 9 * 1024 * 1024, checkJobEligible: r.checkJobEligible, validateSigningPdf: r.validateSigningPdf,
}));
vi.mock('@/server/agreementSigning/jobFiles', async importOriginal => ({
  ...(await importOriginal<object>()), jobPlate: r.jobPlate, storeJobPdf: r.storeJobPdf, attachToJob: r.attachToJob,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: r.logActionAudit }));

import { POST } from './route';

function upload(file?: File) {
  const form = new FormData();
  if (file) form.append('file', file);
  return new NextRequest('http://localhost/', { method: 'POST', body: form });
}
const pdf = (size = 64, type = 'application/pdf') => new File([new Uint8Array(size)], 'New Agreement.pdf', { type });

beforeEach(() => {
  resetHarness();
  h.getActiveForJob.mockResolvedValue(signingRow({ status: 'awaiting' }));
  h.replaceSigning.mockResolvedValue(signingRow({ id: 'sig2', status: 'placing' }));
  r.checkJobEligible.mockResolvedValue(null);
  r.validateSigningPdf.mockResolvedValue({ pageCount: 3, sha256: 'b'.repeat(64) });
  r.jobPlate.mockResolvedValue('SLA1234A');
  r.storeJobPdf.mockResolvedValue({ photoId: 'photo9', url: '/api/uploads/photo9' });
  r.attachToJob.mockResolvedValue(undefined);
});

describe('POST agreement-signing/replace', () => {
  it('404s when the feature is off or not installed', async () => {
    h.ready.mockResolvedValue(false);
    expect((await POST(upload(pdf()), params())).status).toBe(404);
    expect(r.storeJobPdf).not.toHaveBeenCalled();
  });

  it('passes the access rejection through', async () => {
    h.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await POST(upload(pdf()), params())).status).toBe(403);
  });

  it('stores the new PDF on the job, then replaces the awaiting signing', async () => {
    const res = await POST(upload(pdf()), params());
    expect(res.status).toBe(200);
    expect(r.storeJobPdf).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'JOB-1', plate: 'SLA1234A', storedName: 'New-Agreement.pdf', uploadedByUserId: 7,
    }));
    expect(r.attachToJob).toHaveBeenCalledWith('JOB-1', '/api/uploads/photo9');
    expect(h.replaceSigning).toHaveBeenCalledBefore(r.attachToJob);
    expect(r.logActionAudit).toHaveBeenCalled();
    expect(h.replaceSigning).toHaveBeenCalledWith(h.pool, 'sig1', {
      jobId: 'JOB-1', originalPhotoId: 'photo9', originalUrl: '/api/uploads/photo9', originalSha256: 'b'.repeat(64),
      filename: 'New Agreement.pdf', pageCount: 3, createdBy: '7',
    }, '7');
    expect((await res.json()).data).toEqual({ id: 'sig2', status: 'placing', url: '/api/uploads/photo9' });
  });

  it('names the 9 MB signing limit before reading the file', async () => {
    const res = await POST(upload(pdf(9 * 1024 * 1024 + 1)), params());
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'AGREEMENT_SIGN_TOO_LARGE' });
    expect(r.validateSigningPdf).not.toHaveBeenCalled();
  });

  it('calls an empty file empty', async () => {
    expect(await (await POST(upload(pdf(0)), params())).json()).toMatchObject({ error: 'The file is empty.' });
  });

  it('still answers success when only the photo_urls merge fails after replacing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    r.attachToJob.mockRejectedValue(new Error('job gone'));
    expect((await POST(upload(pdf()), params())).status).toBe(200);
    expect(logged).toHaveBeenCalled();
    expect(r.logActionAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      fieldName: undefined, summary: expect.stringContaining('not attached'),
    }));
    logged.mockRestore();
  });

  it.each([[undefined], [pdf(64, 'image/png')], [pdf(10 * 1024 * 1024 + 1)]])('400s on a bad file %#', async file => {
    expect((await POST(upload(file), params())).status).toBe(400);
    expect(r.storeJobPdf).not.toHaveBeenCalled();
  });

  it('refuses before storing when the PDF cannot be signed', async () => {
    r.validateSigningPdf.mockResolvedValue({ error: {
      code: 'AGREEMENT_SIGN_NOT_SCANNED', message: 'Only scanned PDFs can be signed on the phone for now.',
    } });
    const res = await POST(upload(pdf()), params());
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'AGREEMENT_SIGN_NOT_SCANNED' });
    expect(r.storeJobPdf).not.toHaveBeenCalled();
  });

  it('refuses before storing when the job is not Open Rental', async () => {
    r.checkJobEligible.mockResolvedValue({ error: { code: 'AGREEMENT_SIGN_NOT_OPEN_RENTAL', message: 'nope' } });
    const res = await POST(upload(pdf()), params());
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'AGREEMENT_SIGN_NOT_OPEN_RENTAL' });
    expect(r.storeJobPdf).not.toHaveBeenCalled();
  });

  it('409s before storing unless the signing is awaiting', async () => {
    h.getActiveForJob.mockResolvedValue(signingRow({ status: 'signed' }));
    const res = await POST(upload(pdf()), params());
    expect(res.status).toBe(409);
    expect(r.storeJobPdf).not.toHaveBeenCalled();
  });

  it('maps a lost race to 409 with its code', async () => {
    h.replaceSigning.mockRejectedValue(conflict());
    const res = await POST(upload(pdf()), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('AGREEMENT_SIGN_BAD_STATE');
    expect(r.attachToJob).not.toHaveBeenCalled();
    expect(r.logActionAudit).not.toHaveBeenCalled();
  });
});

it('validates a replacement .PDF with missing MIME type', async () => {
  expect((await POST(upload(new File(['%PDF-'], 'scan.PDF')), params())).status).toBe(200);
  expect(r.validateSigningPdf).toHaveBeenCalledOnce();
});
