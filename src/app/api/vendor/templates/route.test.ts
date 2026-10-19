import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), recent: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/repository', () => ({ recentLineDescriptions: m.recent }));

import { GET } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = () => new NextRequest('https://fleet.example/api/vendor/templates', { headers: { host: 'fleet.example' } });

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.recent.mockResolvedValue(['Front bumper respray']);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/vendor/templates', () => {
  it('401 without a session; 503 when the portal is off', async () => {
    m.verify.mockResolvedValue(null);
    expect((await GET(req())).status).toBe(401);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await GET(req())).status).toBe(503);
    expect(m.recent).not.toHaveBeenCalled();
  });

  it('200 with the principal’s descriptions; errors → generic 500', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: ['Front bumper respray'] });
    expect(m.recent).toHaveBeenCalledWith('v1');
    m.recent.mockRejectedValueOnce(new Error('x'));
    expect((await GET(req())).status).toBe(500);
  });
});
