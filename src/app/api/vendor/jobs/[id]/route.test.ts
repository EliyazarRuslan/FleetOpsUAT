import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), get: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/repository', () => ({ getVendorJob: m.get }));

import { GET } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = () => new NextRequest('https://fleet.example/api/vendor/jobs/wj-1', { headers: { host: 'fleet.example' } });
const ctx = (id = 'wj-1') => ({ params: Promise.resolve({ id }) });
const JOB = {
  workshopJobId: 'wj-1', vehicleNumber: 'SGX1234A', vehicleModel: null, jobRef: null, jobStatus: 'CHECK_IN',
  ccrScope: null, ccrRemarks: null, photoUrls: ['/api/uploads/abc', '/uploads/detailing/x/y.jpg'],
  quotations: [], approvedSubtotal: 0, timeline: [],
};

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.get.mockResolvedValue(JOB);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/vendor/jobs/[id]', () => {
  it('401 without a session; 503 when the portal is off', async () => {
    m.verify.mockResolvedValue(null);
    expect((await GET(req(), ctx())).status).toBe(401);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await GET(req(), ctx())).status).toBe(503);
    expect(m.get).not.toHaveBeenCalled();
  });

  it('404 for another vendor’s (or unknown) job and for a bad id', async () => {
    m.get.mockResolvedValue(null);
    const res = await GET(req(), ctx('wj-other'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Job not found');
    expect(m.get).toHaveBeenCalledWith('v1', 'wj-other');
    expect((await GET(req(), ctx('x'.repeat(101)))).status).toBe(404);
  });

  it('200: proxy photo URLs only — never the storage URLs', async () => {
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(m.get).toHaveBeenCalledWith('v1', 'wj-1');
    expect(body.data.photos).toEqual([
      { index: 0, url: '/api/vendor/jobs/wj-1/photos/0' },
      { index: 1, url: '/api/vendor/jobs/wj-1/photos/1' },
    ]);
    expect(body.data.photoUrls).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/\/api\/uploads|\/uploads\/detailing/);
  });

  it('unknown errors → generic 500', async () => {
    m.get.mockRejectedValueOnce(new Error('SELECT secret'));
    const res = await GET(req(), ctx());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });
});
