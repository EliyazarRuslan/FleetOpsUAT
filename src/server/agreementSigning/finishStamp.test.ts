import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { sql } from '@/lib/db';
import { makeScanPdf } from '../../../tests/fixtures/agreementSigning/makeScanPdf';
import { signingRow } from './testing/routeHarness';

const m = vi.hoisted(() => ({
  getById: vi.fn(), setStampResult: vi.fn(), readVerifiedOriginal: vi.fn(), loadUploadBytes: vi.fn(),
  jobPlate: vi.fn(), storeJobPdf: vi.fn(), attachToJob: vi.fn(),
}));
vi.mock('./store', () => ({ getById: m.getById, setStampResult: m.setStampResult }));
vi.mock('./pageImages', () => ({ readVerifiedOriginal: m.readVerifiedOriginal }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.loadUploadBytes }));
vi.mock('./jobFiles', async importOriginal => ({
  ...(await importOriginal<object>()), jobPlate: m.jobPlate, storeJobPdf: m.storeJobPdf, attachToJob: m.attachToJob,
}));

import { finishStamp } from './finishStamp';

const pool = {} as sql.ConnectionPool;
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
let original: Uint8Array;
let png: Buffer;

beforeAll(async () => {
  original = await makeScanPdf({ pages: 2 });
  png = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#ffffff' } }).png().toBuffer();
});

const signed = () => signingRow({
  status: 'signed', stampStatus: 'pending', signPage: 2, boxX: 318, boxY: 570, boxW: 166, boxH: 110,
  originalSha256: sha(original), originalFilename: 'Rental Agreement.pdf',
  signerName: 'Tan Ah Kow', signerDesignation: 'Manager', signerNricLast4: '123A',
  signatureUrl: '/uploads/signatures/s.png', signatureSha256: sha(png), witnessName: 'CCR One',
  signedAtDevice: new Date('2026-12-17T01:15:00Z'), receivedAt: new Date('2026-12-17T01:15:05Z'),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.getById.mockResolvedValue(signed());
  m.readVerifiedOriginal.mockResolvedValue(original);
  m.loadUploadBytes.mockResolvedValue(png);
  m.jobPlate.mockResolvedValue('SLA1234A');
  m.storeJobPdf.mockResolvedValue({ photoId: 'signed1', url: '/api/uploads/signed1' });
  m.setStampResult.mockResolvedValue(signed());
  m.attachToJob.mockResolvedValue(undefined);
});

describe('finishStamp', () => {
  it('stores the stamped copy beside the original, records it and attaches it', async () => {
    expect(await finishStamp(pool, 'sig1')).toEqual({ ok: true });
    const stored = m.storeJobPdf.mock.calls[0][0];
    expect(stored).toMatchObject({ jobId: 'JOB-1', plate: 'SLA1234A', storedName: 'Rental-Agreement-signed.pdf' });
    const doc = await PDFDocument.load(stored.bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(m.setStampResult).toHaveBeenCalledWith(pool, 'sig1', {
      ok: true, signedPhotoId: 'signed1', signedUrl: '/api/uploads/signed1', signedSha256: sha(stored.bytes),
    });
    expect(m.attachToJob).toHaveBeenCalledWith('JOB-1', '/api/uploads/signed1');
    expect(m.setStampResult).toHaveBeenCalledBefore(m.attachToJob);
  });

  it('marks failed without storing when the signature no longer matches its hash', async () => {
    m.getById.mockResolvedValue({ ...signed(), signatureSha256: 'f'.repeat(64) });
    expect(await finishStamp(pool, 'sig1')).toEqual({ ok: false });
    expect(m.storeJobPdf).not.toHaveBeenCalled();
    expect(m.setStampResult).toHaveBeenCalledWith(pool, 'sig1', { ok: false });
  });

  it('marks failed when the original cannot be loaded or verified', async () => {
    m.readVerifiedOriginal.mockRejectedValue(new Error('hash mismatch'));
    expect(await finishStamp(pool, 'sig1')).toEqual({ ok: false });
    expect(m.storeJobPdf).not.toHaveBeenCalled();
    expect(m.setStampResult).toHaveBeenCalledWith(pool, 'sig1', { ok: false });
  });

  it('marks failed when storage throws', async () => {
    m.storeJobPdf.mockRejectedValue(new Error('SharePoint down'));
    expect(await finishStamp(pool, 'sig1')).toEqual({ ok: false });
    expect(m.setStampResult).toHaveBeenCalledWith(pool, 'sig1', { ok: false });
    expect(m.attachToJob).not.toHaveBeenCalled();
  });

  it('keeps the row done when only the photo_urls merge fails', async () => {
    m.attachToJob.mockRejectedValue(new Error('job gone'));
    expect(await finishStamp(pool, 'sig1')).toEqual({ ok: true });
    expect(m.setStampResult).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
  });

  it.each([null, { ...signingRow(), status: 'awaiting' as const }, { ...signingRow(), status: 'signed' as const, stampStatus: 'done' as const }])(
    'does nothing for a row that is not waiting for a stamp %#', async row => {
      m.getById.mockResolvedValue(row);
      expect(await finishStamp(pool, 'sig1')).toEqual({ ok: false });
      expect(m.storeJobPdf).not.toHaveBeenCalled();
      expect(m.setStampResult).not.toHaveBeenCalled();
    });

  it('stamps one signing at a time and shares the result with a concurrent caller', async () => {
    let release!: () => void;
    m.readVerifiedOriginal.mockReturnValue(new Promise(resolve => { release = () => resolve(original); }));
    const first = finishStamp(pool, 'sig1');
    await vi.waitFor(() => expect(m.readVerifiedOriginal).toHaveBeenCalled());
    const second = finishStamp(pool, 'sig1');
    release();
    expect(await Promise.all([first, second])).toEqual([{ ok: true }, { ok: true }]);
    expect(m.storeJobPdf).toHaveBeenCalledTimes(1);
    expect(m.getById).toHaveBeenCalledTimes(1);
  });

  it('prints Passport and the note for a no-NRIC signer', async () => {
    m.getById.mockResolvedValue({ ...signed(), signerNricLast4: null, signerNoNric: true, signerIdNote: 'E1234567' });
    expect(await finishStamp(pool, 'sig1')).toEqual({ ok: true });
  });
});
