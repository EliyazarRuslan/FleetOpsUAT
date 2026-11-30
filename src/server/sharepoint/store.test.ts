import { beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';

const m = vi.hoisted(() => ({
  isSharePointEnabled: vi.fn(() => false),
  uploadFile: vi.fn(),
  insertSharePointMapping: vi.fn(),
  findSharePointByAppUrl: vi.fn(),
  downloadFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  readFile: vi.fn(),
  unlink: vi.fn(),
  deleteDriveItem: vi.fn(),
  deleteSharePointMapping: vi.fn(),
}));

vi.mock('./client', () => ({
  isSharePointEnabled: m.isSharePointEnabled,
  sharePointRootFolder: () => 'FleetOps',
  uploadFile: m.uploadFile,
  moveItem: vi.fn(),
  downloadFile: m.downloadFile,
  deleteDriveItem: m.deleteDriveItem,
}));
vi.mock('./mapping', () => ({
  insertSharePointMapping: m.insertSharePointMapping,
  findSharePointByAppUrl: m.findSharePointByAppUrl,
  deleteSharePointMapping: m.deleteSharePointMapping,
  updateSharePointMappingVehicle: vi.fn(),
  normalizeAppUrl: (u: string) => u,
}));
vi.mock('node:fs/promises', () => ({
  default: { mkdir: m.mkdir, writeFile: m.writeFile, readFile: m.readFile, unlink: m.unlink },
}));
vi.mock('@/lib/runtimeRoots', () => ({ uploadsRoot: () => '/srv/uploads', privateUploadsRoot: () => '/srv/private-uploads' }));

import { putUpload, readUploadByAppUrl, removeUpload, sanitizeVehicleFolder, sharePointFolderSegments } from './store';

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

/**
 * Accident statement files (signed PDFs with the full NRIC, IC / licence
 * scans, signatures) stay on the server even with SharePoint on: a SharePoint
 * copy would be readable by anyone on the site, outside reveal-nric and its
 * audit trail.
 */
describe('private accident files with SharePoint on', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.isSharePointEnabled.mockReturnValue(true);
    m.mkdir.mockResolvedValue(undefined);
    m.writeFile.mockResolvedValue(undefined);
  });

  it('writes to the private root and never uploads or maps the file', async () => {
    const res = await putUpload({
      buffer: Buffer.from('pdf'),
      mimeType: 'application/pdf',
      category: 'accident-reports',
      vehicleNumber: 'SBA1234A',
      extension: 'pdf',
      relativeKey: 'accident-reports/c1/r1/statement.pdf',
    });

    expect(m.uploadFile).not.toHaveBeenCalled();
    expect(m.insertSharePointMapping).not.toHaveBeenCalled();
    expect(m.writeFile).toHaveBeenCalledWith(
      path.join(path.resolve('/srv/private-uploads'), 'accident-reports', 'c1', 'r1', 'statement.pdf'),
      Buffer.from('pdf'),
    );
    expect(res).toEqual({
      appUrl: '/uploads/accident-reports/c1/r1/statement.pdf',
      driveItemId: null,
      webUrl: null,
      storedInSharePoint: false,
    });
  });

  it('keeps a damage settlement PDF (customer data) on the private root too', async () => {
    const res = await putUpload({
      buffer: Buffer.from('pdf'),
      mimeType: 'application/pdf',
      category: 'damage-settlements',
      vehicleNumber: 'SBA1234A',
      extension: 'pdf',
      relativeKey: 'damage-settlements/a1/0f8fad5b.pdf',
    });

    expect(m.uploadFile).not.toHaveBeenCalled();
    expect(m.insertSharePointMapping).not.toHaveBeenCalled();
    expect(m.writeFile).toHaveBeenCalledWith(
      path.join(path.resolve('/srv/private-uploads'), 'damage-settlements', 'a1', '0f8fad5b.pdf'),
      Buffer.from('pdf'),
    );
    expect(res.appUrl).toBe('/uploads/damage-settlements/a1/0f8fad5b.pdf');
  });

  it('keeps a pre-open QC Log PDF on the private root and off SharePoint', async () => {
    const res = await putUpload({
      buffer: Buffer.from('pdf'),
      mimeType: 'application/pdf',
      category: 'preopen-qc',
      vehicleNumber: 'SBA1234A',
      extension: 'pdf',
      relativeKey: 'preopen-qc/c1/0f8fad5b.pdf',
    });

    expect(m.uploadFile).not.toHaveBeenCalled();
    expect(m.insertSharePointMapping).not.toHaveBeenCalled();
    expect(m.writeFile).toHaveBeenCalledWith(
      path.join(path.resolve('/srv/private-uploads'), 'preopen-qc', 'c1', '0f8fad5b.pdf'),
      Buffer.from('pdf'),
    );
    expect(res).toEqual({
      appUrl: '/uploads/preopen-qc/c1/0f8fad5b.pdf',
      driveItemId: null,
      webUrl: null,
      storedInSharePoint: false,
    });
  });

  it('still sends other uploads to SharePoint', async () => {
    m.uploadFile.mockResolvedValue({ id: 'drive-1', webUrl: 'https://sp/x' });

    const res = await putUpload({
      buffer: Buffer.from('jpg'),
      mimeType: 'image/jpeg',
      category: 'breakdown-photos',
      vehicleNumber: 'SBA1234A',
      extension: 'jpg',
      relativeKey: 'breakdown-photos/SBA1234A/p.jpg',
    });

    expect(m.uploadFile).toHaveBeenCalledOnce();
    expect(res.storedInSharePoint).toBe(true);
  });

  it('reads the local copy before any SharePoint mapping', async () => {
    m.readFile.mockResolvedValue(Buffer.from('local'));

    const res = await readUploadByAppUrl('/uploads/accident-reports/c1/r1/masked.pdf');

    expect(res).toEqual({ buffer: Buffer.from('local'), contentType: 'application/pdf' });
    expect(m.findSharePointByAppUrl).not.toHaveBeenCalled();
  });

  it('falls back to a SharePoint copy stored before the change', async () => {
    m.readFile.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));
    m.findSharePointByAppUrl.mockResolvedValue({ driveItemId: 'drive-9', contentType: 'application/pdf' });
    m.downloadFile.mockResolvedValue({ buffer: Buffer.from('sp'), contentType: 'application/octet-stream' });

    const res = await readUploadByAppUrl('/uploads/accident-reports/c1/r1/old.pdf');

    expect(res).toEqual({ buffer: Buffer.from('sp'), contentType: 'application/pdf' });
  });
});

describe('removeUpload', () => {
  beforeEach(() => vi.clearAllMocks());

  it('removes a SharePoint file and its mapping row', async () => {
    m.findSharePointByAppUrl.mockResolvedValue({ driveItemId: 'item-9', appUrl: '/uploads/breakdown-photos/u1/a.jpg' });
    m.deleteDriveItem.mockResolvedValue('deleted');
    await expect(removeUpload('/uploads/breakdown-photos/u1/a.jpg')).resolves.toBe('sharepoint');
    expect(m.deleteDriveItem).toHaveBeenCalledWith('item-9');
    expect(m.deleteSharePointMapping).toHaveBeenCalledWith('/uploads/breakdown-photos/u1/a.jpg');
    expect(m.unlink).not.toHaveBeenCalled();
  });

  it('removes a file kept on disk when there is no SharePoint mapping', async () => {
    m.findSharePointByAppUrl.mockResolvedValue(null);
    await expect(removeUpload('/uploads/breakdown-photos/u1/a.jpg')).resolves.toBe('disk');
    expect(m.unlink).toHaveBeenCalledWith(path.resolve('/srv/uploads', 'breakdown-photos', 'u1', 'a.jpg'));
  });

  it('a file that is already gone is not an error', async () => {
    m.findSharePointByAppUrl.mockResolvedValue(null);
    m.unlink.mockRejectedValue(Object.assign(new Error('nope'), { code: 'ENOENT' }));
    await expect(removeUpload('/uploads/breakdown-photos/u1/a.jpg')).resolves.toBe('missing');
  });

  it('never touches a path outside the uploads roots', async () => {
    m.findSharePointByAppUrl.mockResolvedValue(null);
    await expect(removeUpload('/uploads/../../etc/passwd')).resolves.toBe('missing');
    expect(m.unlink).not.toHaveBeenCalled();
  });
});

