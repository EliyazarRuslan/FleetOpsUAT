import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  resolveServedBytes: vi.fn(),
  defaultLoader: vi.fn(),
  findUnique: vi.fn(),
  readFile: vi.fn(),
}));
vi.mock('@/server/sharepoint/serve', () => ({ resolveServedBytes: m.resolveServedBytes }));
vi.mock('./pdf', () => ({ defaultVoucherImageLoader: m.defaultLoader }));
vi.mock('@/server/db', () => ({ db: { photo: { findUnique: m.findUnique } } }));
vi.mock('@/lib/file-storage', () => ({ readFile: m.readFile }));

import { loadUploadBytes } from './uploadBytes';

const PNG = Buffer.from('89504e47', 'hex');

beforeEach(() => {
  vi.clearAllMocks();
  m.resolveServedBytes.mockResolvedValue(null);
  m.defaultLoader.mockResolvedValue(null);
  m.findUnique.mockResolvedValue(null);
});

describe('loadUploadBytes', () => {
  it('reads a signature stored in SharePoint (not on this disk) through the shared resolver', async () => {
    m.resolveServedBytes.mockResolvedValue({ buffer: PNG, contentType: 'image/png' });
    const bytes = await loadUploadBytes('/uploads/breakdown-photos/unlinked/sig.png');
    expect(bytes).toEqual(PNG);
    expect(m.resolveServedBytes).toHaveBeenCalledWith({ appUrl: '/uploads/breakdown-photos/unlinked/sig.png' });
    expect(m.defaultLoader).not.toHaveBeenCalled();
  });

  it('falls back to the disk roots when the resolver finds nothing', async () => {
    m.defaultLoader.mockResolvedValue(PNG);
    expect(await loadUploadBytes('/uploads/legacy/sig.png')).toEqual(PNG);
    expect(m.defaultLoader).toHaveBeenCalledWith('/uploads/legacy/sig.png');
  });

  it('a resolver failure degrades to the disk fallback, never throws', async () => {
    m.resolveServedBytes.mockRejectedValue(new Error('graph down'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.defaultLoader.mockResolvedValue(PNG);
    expect(await loadUploadBytes('/uploads/x.png')).toEqual(PNG);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('still resolves /api/uploads/<id> rows via the Photo table when unmapped', async () => {
    m.findUnique.mockResolvedValue({ filename: 'photos/a.jpg' });
    m.readFile.mockResolvedValue(PNG);
    expect(await loadUploadBytes('/api/uploads/abc123')).toEqual(PNG);
  });

  it('returns null when nothing can serve the url', async () => {
    expect(await loadUploadBytes('/uploads/nowhere.png')).toBeNull();
  });
});
