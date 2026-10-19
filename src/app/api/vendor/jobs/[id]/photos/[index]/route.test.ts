import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), get: vi.fn(), resolve: vi.fn(), photo: vi.fn(), readFile: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/repository', () => ({ getVendorJob: m.get }));
vi.mock('@/server/sharepoint/serve', () => ({ resolveServedBytes: m.resolve }));
vi.mock('@/server/db', () => ({ db: { photo: { findUnique: m.photo } } }));
vi.mock('@/lib/file-storage', () => ({ readFile: m.readFile }));

import { GET } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = () => new NextRequest('https://fleet.example/api/vendor/jobs/wj-1/photos/0', { headers: { host: 'fleet.example' } });
const ctx = (index = '0', id = 'wj-1') => ({ params: Promise.resolve({ id, index }) });
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.get.mockResolvedValue({ workshopJobId: 'wj-1', photoUrls: ['/uploads/detailing/a.jpg', '/api/uploads/ph1', '/uploads/x/doc.pdf'] });
  m.resolve.mockImplementation(async ({ appUrl }: { appUrl?: string }) => {
    if (appUrl === '/uploads/detailing/a.jpg') return { buffer: JPEG, contentType: 'image/jpeg' };
    if (appUrl === '/uploads/x/doc.pdf') return { buffer: Buffer.from('%PDF-1.4'), contentType: 'application/pdf' };
    return null;
  });
  m.photo.mockResolvedValue(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/vendor/jobs/[id]/photos/[index]', () => {
  it('401 without a session; 503 when the portal is off', async () => {
    m.verify.mockResolvedValue(null);
    expect((await GET(req(), ctx())).status).toBe(401);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await GET(req(), ctx())).status).toBe(503);
    expect(m.get).not.toHaveBeenCalled();
  });

  it('streams the indexed photo of the principal’s job with private/nosniff/inline headers', async () => {
    const res = await GET(req(), ctx('0'));
    expect(res.status).toBe(200);
    expect(m.get).toHaveBeenCalledWith('v1', 'wj-1');
    expect(m.resolve).toHaveBeenCalledWith({ appUrl: '/uploads/detailing/a.jpg' });
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    expect(res.headers.get('vary')).toBe('Cookie');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-disposition')).toBe('inline');
    expect(Buffer.from(await res.arrayBuffer()).equals(JPEG)).toBe(true);
  });

  it('falls back to the Photo row storage file for /api/uploads/<id> (same path as /api/uploads)', async () => {
    m.photo.mockResolvedValue({ id: 'ph1', filename: 'photos/ph1.png', mimeType: 'image/png' });
    m.readFile.mockResolvedValue(Buffer.from([0x89, 0x50]));
    const res = await GET(req(), ctx('1'));
    expect(res.status).toBe(200);
    expect(m.photo).toHaveBeenCalledWith({ where: { id: 'ph1' } });
    expect(m.resolve).toHaveBeenCalledWith({ storageSubPath: 'photos/ph1.png' });
    expect(res.headers.get('content-type')).toBe('image/png');
  });

  it('404: out-of-range / malformed index, other vendor’s job, non-image, missing file', async () => {
    expect((await GET(req(), ctx('3'))).status).toBe(404);
    expect((await GET(req(), ctx('-1'))).status).toBe(404);
    expect((await GET(req(), ctx('01'))).status).toBe(404);
    expect((await GET(req(), ctx('1.5'))).status).toBe(404);
    expect((await GET(req(), ctx('2'))).status).toBe(404); // PDF
    expect((await GET(req(), ctx('1'))).status).toBe(404); // no Photo row
    m.get.mockResolvedValue(null);
    expect((await GET(req(), ctx('0', 'wj-other'))).status).toBe(404);
    expect(m.get).toHaveBeenLastCalledWith('v1', 'wj-other');
  });

  it('refuses SVG even when stored as an image type', async () => {
    m.resolve.mockResolvedValue({ buffer: Buffer.from('<svg/>'), contentType: 'image/svg+xml' });
    expect((await GET(req(), ctx('0'))).status).toBe(404);
  });

  it('unknown errors → generic 500', async () => {
    m.resolve.mockRejectedValueOnce(new Error('graph token secret'));
    const res = await GET(req(), ctx('0'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });
});
