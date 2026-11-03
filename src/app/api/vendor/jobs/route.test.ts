import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), list: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/repository', () => ({ listVendorJobs: m.list, MAX_PAGE: 10_000, PAGE_SIZE: 50 }));

import { GET } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = (qs = '') => new NextRequest(`https://fleet.example/api/vendor/jobs${qs}`, { headers: { host: 'fleet.example' } });

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.list.mockResolvedValue({ rows: [{ workshopJobId: 'wj-1' }], total: 1 });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/vendor/jobs', () => {
  it('401 without a session; 503 when the portal is off', async () => {
    m.verify.mockResolvedValue(null);
    expect((await GET(req())).status).toBe(401);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await GET(req())).status).toBe(503);
    expect(m.list).not.toHaveBeenCalled();
  });

  it('400 on a bad bucket, page or an unknown query key (no vendorId override)', async () => {
    expect((await GET(req('?bucket=ALL'))).status).toBe(400);
    expect((await GET(req('?page=0'))).status).toBe(400);
    expect((await GET(req('?page=abc'))).status).toBe(400);
    expect((await GET(req('?vendorId=v2'))).status).toBe(400);
    expect(m.list).not.toHaveBeenCalled();
  });

  it('200: lists the principal’s jobs with paging meta, no-store', async () => {
    const res = await GET(req('?bucket=PENDING&page=2'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: [{ workshopJobId: 'wj-1' }], meta: { total: 1, page: 2, limit: 50 } });
    expect(m.list).toHaveBeenCalledWith('v1', { bucket: 'PENDING', page: 2 });
  });

  it('defaults to ACTION page 1; unknown errors → generic 500', async () => {
    await GET(req());
    expect(m.list).toHaveBeenCalledWith('v1', { bucket: 'ACTION', page: 1 });
    m.list.mockRejectedValueOnce(new Error('SELECT secret'));
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });
});
