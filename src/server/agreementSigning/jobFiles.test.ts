import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ put: vi.fn(), map: vi.fn(), create: vi.fn(), merge: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({ putStorageFile: m.put, mapExtraAppUrl: m.map }));
vi.mock('@/server/db', () => ({ db: { photo: { create: m.create } } }));
vi.mock('@/server/detailingPhotos', () => ({ mergeDetailingJobPhotoUrls: m.merge }));
vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar' } }));

import { attachToJob, fileStem, storeJobPdf } from './jobFiles';

beforeEach(() => {
  vi.clearAllMocks();
  m.put.mockImplementation(async (a: { subPath: string }) => ({ subPath: a.subPath, storedInSharePoint: true, driveItemId: 'drive1' }));
  m.create.mockResolvedValue({ id: 'photo1' });
  m.merge.mockResolvedValue(true);
});

describe('jobFiles', () => {
  it.each([
    ['Rental Agreement.PDF', 'Rental-Agreement'],
    ['../../etc/passwd.pdf', 'etc-passwd'],
    ['林.pdf', 'agreement'],
    [`${'a'.repeat(120)}.pdf`, 'a'.repeat(80)],
  ])('makes a safe stem from %s', (name, stem) => expect(fileStem(name)).toBe(stem));

  it('stores a PDF in the plate folder, records it and maps the upload URL', async () => {
    const out = await storeJobPdf({
      jobId: 'J1', plate: 'SLA1A', bytes: new Uint8Array([1, 2, 3]), storedName: 'x-signed.pdf',
      caption: 'Detailing job J1 signed agreement', uploadedByUserId: null,
    });
    expect(out).toEqual({ photoId: 'photo1', url: '/api/uploads/photo1' });
    expect(m.put.mock.calls[0][0]).toMatchObject({ mimeType: 'application/pdf', category: 'detailing', vehicleNumber: 'SLA1A' });
    expect(m.put.mock.calls[0][0].subPath).toMatch(/^photos\/detailing\/\d+-[0-9a-f]{8}-x-signed\.pdf$/);
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      category: 'detailing', mimeType: 'application/pdf', sizeBytes: 3, uploadedByUserId: null,
    }) });
    expect(m.map).toHaveBeenCalledWith(expect.objectContaining({ driveItemId: 'drive1', appUrl: '/api/uploads/photo1' }));
  });

  it('throws when the job is gone at merge time', async () => {
    m.merge.mockResolvedValue(false);
    await expect(attachToJob('J1', '/api/uploads/p')).rejects.toThrow(/not found/);
  });
});
