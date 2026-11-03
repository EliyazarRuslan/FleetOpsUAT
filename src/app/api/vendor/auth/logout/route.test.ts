import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), audit: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), sql: {} }));
vi.mock('@/server/audit', () => ({ logAudit: m.audit }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));

import { POST } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = (origin = 'https://fleet.example') => new NextRequest('https://fleet.example/api/vendor/auth/logout', {
  method: 'POST', headers: { origin, host: 'fleet.example' },
});

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  m.verify.mockReset().mockResolvedValue(principal);
  m.audit.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/vendor/auth/logout', () => {
  it('clears the cookie and audits the signed-in vendor', async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/fleetops_vendor=;.*Max-Age=0/i);
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VENDOR_LOGOUT', recordId: 'u1' }));
  });

  it('is idempotent without a session', async () => {
    m.verify.mockResolvedValue(null);
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('403 for a foreign origin', async () => {
    expect((await POST(req('https://evil.example'))).status).toBe(403);
  });
});
