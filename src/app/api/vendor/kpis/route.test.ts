import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), kpis: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/repository', () => ({ getVendorKpis: m.kpis }));

import { GET } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = () => new NextRequest('https://fleet.example/api/vendor/kpis', { headers: { host: 'fleet.example' } });
const KPIS = { awaitingQuote: 2, pendingApproval: 1, authorised: 3, avgApprovalHours: 4.5 };

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.kpis.mockResolvedValue(KPIS);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/vendor/kpis', () => {
  it('401 without a session; 503 when the portal is off; 403 while a password change is due', async () => {
    m.verify.mockResolvedValue(null);
    expect((await GET(req())).status).toBe(401);
    m.verify.mockResolvedValue({ ...principal, mustChangePassword: true });
    expect((await GET(req())).status).toBe(403);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await GET(req())).status).toBe(503);
    expect(m.kpis).not.toHaveBeenCalled();
  });

  it('200 for the principal’s vendor; errors → generic 500', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: KPIS });
    expect(m.kpis).toHaveBeenCalledWith('v1');
    m.kpis.mockRejectedValueOnce(new Error('boom internals'));
    const r500 = await GET(req());
    expect(r500.status).toBe(500);
    expect(JSON.stringify(await r500.json())).not.toContain('internals');
  });
});
