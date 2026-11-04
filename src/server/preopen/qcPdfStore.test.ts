import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: {}, getPool: vi.fn(), getReadPool: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn(), readUploadByAppUrl: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));

import { isPrivateUploadKey } from '@/lib/privateUploads';
import type { QcLayoutDetail } from './qcPdfLayout';
import { QC_BUCKET, isQcPdfUrl, loadQcPhotos, readQcPdf, renderAndStoreQc, type QcPdfDeps } from './qcPdfStore';

const ID = '6f1c1d1e-0000-4000-8000-000000000001';
const OTHER = '6f1c1d1e-0000-4000-8000-000000000002';
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const URL_OK = `/uploads/preopen-qc/${ID}/${UUID}.pdf`;

const photo = (id: string, kind: string, over: Record<string, unknown> = {}) => ({
  id, markId: null, kind, angle: null, url: `/uploads/vehicle-condition/${id}.jpg`, ...over,
});

const detail = (photos: ReturnType<typeof photo>[] = []): QcLayoutDetail => ({
  ref: 'POC-2026-00012',
  vehicleNumber: 'SBZ1234A',
  submittedByName: 'Field Ong',
  submittedAt: '2026-11-04T01:30:00.000Z',
  formSections: [],
  actions: [],
  stage1: { marks: [{ id: 'm1', zone: 'Bonnet', damageType: 'SCRATCH' }], photos },
});

const SIGNER = { name: 'Quinn Lead', signedAt: '2026-11-04T06:00:00.000Z' };

describe('QC PDF url shape', () => {
  it('uses the private preopen-qc bucket', () => {
    expect(QC_BUCKET).toBe('preopen-qc');
    expect(isPrivateUploadKey(`${QC_BUCKET}/${ID}/${UUID}.pdf`)).toBe(true);
  });

  it('accepts only /uploads/preopen-qc/<checkId>/<uuid>.pdf', () => {
    expect(isQcPdfUrl(URL_OK, ID)).toBe(true);
    for (const bad of [
      URL_OK.replace(ID, OTHER),
      `/uploads/damage-settlements/${ID}/${UUID}.pdf`,
      `/uploads/Preopen-QC/${ID}/${UUID}.pdf`,
      `/uploads/preopen-qc/${ID}/../${UUID}.pdf`,
      `/uploads/preopen-qc/${ID}/${UUID}.PDF`,
      `/uploads/preopen-qc/${ID}/not-a-uuid.pdf`,
      `/uploads/preopen-qc/${ID}/${UUID}.pdf?x=1`,
      `https://x${URL_OK}`,
      `/api/media/preopen-qc/${ID}/${UUID}.pdf`,
      '',
      null,
      undefined,
    ]) expect(isQcPdfUrl(bad, ID)).toBe(false);
  });
});

describe('renderAndStoreQc', () => {
  it('stores a %PDF under preopen-qc/<id>/<uuid>.pdf for the plate and returns the url', async () => {
    const store = vi.fn<QcPdfDeps['store']>(async (key) => `/uploads/${key}`);
    const url = await renderAndStoreQc(ID, { detail: detail(), signer: SIGNER }, { store, loadPhoto: vi.fn(), read: vi.fn() });
    expect(isQcPdfUrl(url, ID)).toBe(true);
    const [key, bytes, plate] = store.mock.calls[0];
    expect(key).toMatch(new RegExp(`^preopen-qc/${ID}/[0-9a-f-]{36}\\.pdf$`));
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    expect(plate).toBe('SBZ1234A');
  });

  it('throws when the stored url is not a QC url for this check', async () => {
    const store = vi.fn(async () => `/uploads/preopen-qc/${OTHER}/${UUID}.pdf`);
    await expect(renderAndStoreQc(ID, { detail: detail(), signer: SIGNER }, { store, loadPhoto: vi.fn(), read: vi.fn() }))
      .rejects.toThrow(/unexpected stored url/);
  });

  it('a photo that fails to load is skipped, not fatal', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = vi.fn(async (key: string) => `/uploads/${key}`);
    const loadPhoto = vi.fn(async () => { throw new Error('gone'); });
    const url = await renderAndStoreQc(ID, { detail: detail([photo('w1', 'WALKAROUND', { angle: 'FRONT' })]), signer: SIGNER },
      { store, loadPhoto, read: vi.fn() });
    expect(isQcPdfUrl(url, ID)).toBe(true);
    expect(loadPhoto).toHaveBeenCalledWith('/uploads/vehicle-condition/w1.jpg');
  });
});

describe('loadQcPhotos', () => {
  it('drops photos that did not load and renumbers, so captions match the printed photos', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const jpg = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#888' } }).jpeg().toBuffer();
    const photos = [
      photo('w1', 'WALKAROUND', { angle: 'FRONT' }),
      photo('w2', 'WALKAROUND', { angle: 'REAR' }),
      photo('p1', 'MARK', { markId: 'm1' }),
    ];
    const loaded = await loadQcPhotos(detail(photos), async (url) => {
      if (url.includes('w1')) throw new Error('gone');
      return url.includes('w2') ? null : jpg;
    });
    expect(loaded.detail.stage1?.photos.map((p) => p.url)).toEqual(['/uploads/vehicle-condition/p1.jpg']);
    expect(loaded.bytes).toEqual([jpg]);
  });

  it('a check without Stage 1 evidence loads nothing', async () => {
    const loadPhoto = vi.fn();
    const loaded = await loadQcPhotos({ ...detail(), stage1: null }, loadPhoto);
    expect(loaded.bytes).toEqual([]);
    expect(loadPhoto).not.toHaveBeenCalled();
  });
});

describe('readQcPdf', () => {
  it('never reads a url that is not this check\'s QC url', async () => {
    const read = vi.fn();
    for (const bad of [null, '/uploads/other/x.pdf', URL_OK.replace(ID, OTHER)]) {
      expect(await readQcPdf(ID, bad, { read })).toBeNull();
    }
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the stored bytes for a valid url', async () => {
    const bytes = Buffer.from('%PDF-1.7');
    const read = vi.fn(async () => bytes);
    expect(await readQcPdf(ID, URL_OK, { read })).toBe(bytes);
    expect(read).toHaveBeenCalledWith(URL_OK);
  });
});
