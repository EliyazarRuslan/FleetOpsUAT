import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), name: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/users', () => ({ getVendorName: m.name }));

import { GET } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: true };
const req = () => new NextRequest('https://fleet.example/api/vendor/auth/me');

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  m.verify.mockReset().mockResolvedValue(principal);
  m.name.mockReset().mockResolvedValue('Ahmad Motors');
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/vendor/auth/me', () => {
  it('returns the vendor user and vendor name, even with a pending password change', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      success: true,
      data: { displayName: 'Ahmad', username: 'ahmad', mustChangePassword: true, vendorName: 'Ahmad Motors' },
    });
    expect(m.name).toHaveBeenCalledWith('v1');
  });

  it('401 without a session', async () => {
    m.verify.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(m.name).not.toHaveBeenCalled();
  });
});
