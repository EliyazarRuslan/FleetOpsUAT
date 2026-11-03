import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), mark: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/readyReturn', () => ({ markReadyToReturn: m.mark }));

import { VendorQuoteError } from '@/server/vendorPortal/lifecycle.input';
import { QuoteLockBusy } from '@/server/vendorPortal/lifecycle.lock';
import { POST } from './route';

const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = (body: unknown, headers: Record<string, string> = {}) => new NextRequest('https://fleet.example/api/vendor/jobs/wj-1/ready-return', {
  method: 'POST',
  headers: { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json', 'idempotency-key': KEY, ...headers },
  body: JSON.stringify(body),
});
const ctx = (id = 'wj-1') => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.mark.mockResolvedValue({ status: 'READY_RETURN', at: '2026-10-19T03:00:00.000Z' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/vendor/jobs/[id]/ready-return', () => {
  it('401 without a session; 503 when the portal is off; 403 cross-origin', async () => {
    m.verify.mockResolvedValue(null);
    expect((await POST(req({}), ctx())).status).toBe(401);
    m.verify.mockResolvedValue(principal);
    expect((await POST(req({}, { origin: 'https://evil.example' }), ctx())).status).toBe(403);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await POST(req({}), ctx())).status).toBe(503);
    expect(m.mark).not.toHaveBeenCalled();
  });

  it('400 without a UUID Idempotency-Key or with a bad body; 415 non-JSON', async () => {
    expect((await POST(req({}, { 'idempotency-key': 'nope' }), ctx())).status).toBe(400);
    expect((await POST(req({ note: 5 }), ctx())).status).toBe(400);
    expect((await POST(req({ vendorId: 'v2' }), ctx())).status).toBe(400);
    expect((await POST(req({}, { 'content-type': 'text/plain' }), ctx())).status).toBe(415);
    expect(m.mark).not.toHaveBeenCalled();
  });

  it('200: delegates with the principal’s vendor (never a client value), no-store', async () => {
    const res = await POST(req({ note: 'Done', estimatedReadyAt: null }), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { status: 'READY_RETURN', at: '2026-10-19T03:00:00.000Z' } });
    expect(m.mark).toHaveBeenCalledWith(
      { vendorId: 'v1', vendorUserId: 'u1', username: 'ahmad', displayName: 'Ahmad' },
      'wj-1',
      { idempotencyKey: KEY, note: 'Done', estimatedReadyAt: null },
    );
  });

  it('maps VendorQuoteError / QuoteLockBusy statuses; unknown errors → generic 500', async () => {
    m.mark.mockRejectedValueOnce(new VendorQuoteError('A supplementary quote is still waiting for approval', 409));
    const r409 = await POST(req({}), ctx());
    expect(r409.status).toBe(409);
    expect((await r409.json()).error).toMatch(/supplementary/);
    m.mark.mockRejectedValueOnce(new VendorQuoteError('Job not found', 404));
    expect((await POST(req({}), ctx())).status).toBe(404);
    m.mark.mockRejectedValueOnce(new QuoteLockBusy());
    expect((await POST(req({}), ctx())).status).toBe(409);
    m.mark.mockRejectedValueOnce(new Error('SELECT secret FROM x'));
    const r500 = await POST(req({}), ctx());
    expect(r500.status).toBe(500);
    expect(JSON.stringify(await r500.json())).not.toContain('secret');
    expect(console.error).toHaveBeenCalled();
  });
});
