import { beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';

const m = vi.hoisted(() => ({
  isSharePointEnabled: vi.fn(() => false),
  uploadFile: vi.fn(),
  insertSharePointMapping: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('./client', () => ({
  isSharePointEnabled: m.isSharePointEnabled,
  sharePointRootFolder: () => 'FleetOps',
  uploadFile: m.uploadFile,
  moveItem: vi.fn(),
  downloadFile: vi.fn(),
}));
vi.mock('./mapping', () => ({
  insertSharePointMapping: m.insertSharePointMapping,
  findSharePointByAppUrl: vi.fn(),
  updateSharePointMappingVehicle: vi.fn(),
  normalizeAppUrl: (u: string) => u,
}));
vi.mock('node:fs/promises', () => ({
  default: { mkdir: m.mkdir, writeFile: m.writeFile, readFile: vi.fn() },
}));
vi.mock('@/lib/runtimeRoots', () => ({ uploadsRoot: () => '/srv/uploads', privateUploadsRoot: () => '/srv/private-uploads' }));

import { putUpload, sanitizeVehicleFolder, sharePointFolderSegments } from './store';

describe('sharePointFolderSegments', () => {
  it('creates a plate folder from the vehicle number', () => {
    expect(sanitizeVehicleFolder('GBM6834D')).toBe('GBM6834D');
    expect(sharePointFolderSegments('GBM6834D', 'mobile-photos')).toEqual([
      'FleetOps',
      'GBM6834D',
      'mobile-photos',
    ]);
  });

  it('falls back to _unlinked when the plate is missing', () => {
    expect(sanitizeVehicleFolder(null)).toBe('_unlinked');
    expect(sanitizeVehicleFolder('  ')).toBe('_unlinked');
    expect(sharePointFolderSegments('', 'detailing')).toEqual([
      'FleetOps',
      '_unlinked',
      'detailing',
    ]);
  });

  it('strips characters that are not valid in a SharePoint folder name', () => {
    expect(sanitizeVehicleFolder('gbm-6834 d')).toBe('GBM-6834D');
  });
});

/**
 * `/api/mobile/photos` scopes a client-supplied deterministic key by the
 * uploader with a per-owner SUBFOLDER, so `putUpload` has to carry a nested
 * `relativeKey` through to disk intact — and SharePoint, whose folder layout
 * is flat per category, needs the owner folded into the FILENAME instead.
 */
describe('putUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.isSharePointEnabled.mockReturnValue(false);
    m.mkdir.mockResolvedValue(undefined);
    m.writeFile.mockResolvedValue(undefined);
    m.uploadFile.mockResolvedValue({ id: 'drive-1', webUrl: 'https://sp/x', name: 'x', mimeType: 'image/jpeg' });
  });

  const args = {
    buffer: Buffer.from('bytes'),
    mimeType: 'image/jpeg',
    category: 'breakdown-photos',
    vehicleNumber: null,
    extension: 'jpg',
  };

  it('creates the nested directories for a multi-segment relativeKey on disk', async () => {
    const res = await putUpload({ ...args, relativeKey: 'breakdown-photos/unlinked/mu-1/photo-abc.jpg' });

    const dir = path.join('/srv/uploads', 'breakdown-photos', 'unlinked', 'mu-1');
    const file = path.join(dir, 'photo-abc.jpg');
    expect(m.mkdir).toHaveBeenCalledWith(dir, { recursive: true });
    expect(m.writeFile).toHaveBeenCalledWith(file, args.buffer);
    expect(res.appUrl).toBe('/uploads/breakdown-photos/unlinked/mu-1/photo-abc.jpg');
    expect(res.storedInSharePoint).toBe(false);
  });

  it('writes an accident statement file under the private root, never public/uploads', async () => {
    const res = await putUpload({ ...args, category: 'accident-reports', relativeKey: 'accident-reports/r1/mu-1/f.jpg' });

    expect(m.writeFile).toHaveBeenCalledWith(path.join(path.resolve('/srv/private-uploads'), 'accident-reports', 'r1', 'mu-1', 'f.jpg'), args.buffer);
    expect(res.appUrl).toBe('/uploads/accident-reports/r1/mu-1/f.jpg');
  });

  it('refuses a key that climbs out of its root', async () => {
    await expect(putUpload({ ...args, relativeKey: 'breakdown-photos/../../x.jpg' })).rejects.toThrow(/outside its root/);
    expect(m.writeFile).not.toHaveBeenCalled();
  });

  it('defaults the SharePoint filename to the relativeKey basename', async () => {
    m.isSharePointEnabled.mockReturnValue(true);

    await putUpload({ ...args, relativeKey: 'breakdown-photos/unlinked/photo-abc.jpg' });

    expect(m.uploadFile).toHaveBeenCalledWith(
      ['FleetOps', '_unlinked', 'breakdown-photos'],
      'photo-abc.jpg',
      args.buffer,
      'image/jpeg',
    );
  });

  it('uses sharePointFileName when given — SharePoint is flat, so the owner rides in the name', async () => {
    m.isSharePointEnabled.mockReturnValue(true);

    const res = await putUpload({
      ...args,
      relativeKey: 'breakdown-photos/unlinked/mu-1/photo-abc.jpg',
      sharePointFileName: 'mu-1-photo-abc.jpg',
    });

    expect(m.uploadFile).toHaveBeenCalledWith(
      ['FleetOps', '_unlinked', 'breakdown-photos'],
      'mu-1-photo-abc.jpg',
      args.buffer,
      'image/jpeg',
    );
    // The app URL keeps the nested shape regardless of the SharePoint name.
    expect(res.appUrl).toBe('/uploads/breakdown-photos/unlinked/mu-1/photo-abc.jpg');
    expect(m.insertSharePointMapping).toHaveBeenCalledWith(
      expect.objectContaining({ appUrl: '/uploads/breakdown-photos/unlinked/mu-1/photo-abc.jpg' }),
    );
  });
});
