import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), add: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/lifecycle', () => ({ addSupplementary: m.add }));

import { VendorQuoteError } from '@/server/vendorPortal/lifecycle.input';
import { QuoteLockBusy } from '@/server/vendorPortal/lifecycle.lock';
import { POST } from './route';

const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const LINES = [{ itemType: 'LABOUR', description: 'Extra panel', quantity: 1, unitPrice: 100 }];
const req = (body: unknown, headers: Record<string, string> = {}) => new NextRequest('https://fleet.example/api/vendor/jobs/wj-1/supplementary', {
  method: 'POST',
  headers: { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json', 'idempotency-key': KEY, ...headers },
  body: JSON.stringify(body),
});
const ctx = (id = 'wj-1') => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.add.mockResolvedValue({ id: 9, status: 'PENDING' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/vendor/jobs/[id]/supplementary', () => {
  it('401 without a session; 503 when the portal is off; 403 cross-origin', async () => {
    m.verify.mockResolvedValue(null);
    expect((await POST(req({ lines: LINES }), ctx())).status).toBe(401);
    m.verify.mockResolvedValue(principal);
    expect((await POST(req({ lines: LINES }, { origin: 'https://evil.example' }), ctx())).status).toBe(403);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await POST(req({ lines: LINES }), ctx())).status).toBe(503);
    expect(m.add).not.toHaveBeenCalled();
  });

  it('400 without a UUID Idempotency-Key or with a bad body; 415 non-JSON', async () => {
    expect((await POST(req({ lines: LINES }, { 'idempotency-key': '' }), ctx())).status).toBe(400);
    expect((await POST(req({ lines: 'x' }), ctx())).status).toBe(400);
    expect((await POST(req({ lines: LINES, vendorId: 'v2' }), ctx())).status).toBe(400);
    expect((await POST(req({ lines: LINES }, { 'content-type': 'text/plain' }), ctx())).status).toBe(415);
    expect(m.add).not.toHaveBeenCalled();
  });

  it('201: delegates with the principal’s vendor (never a client value)', async () => {
    const res = await POST(req({ lines: LINES, notes: 'Found more damage' }), ctx());
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { id: 9, status: 'PENDING' } });
    expect(m.add).toHaveBeenCalledWith(
      { vendorId: 'v1', vendorUserId: 'u1', username: 'ahmad', displayName: 'Ahmad' },
      'wj-1',
      { lines: LINES, notes: 'Found more damage', idempotencyKey: KEY },
    );
  });

  it('404 for another vendor’s job; maps 409 / busy; unknown → generic 500', async () => {
    m.add.mockRejectedValueOnce(new VendorQuoteError('Job not found', 404));
    expect((await POST(req({ lines: LINES }), ctx('wj-other'))).status).toBe(404);
    m.add.mockRejectedValueOnce(new VendorQuoteError('A supplementary quote is already waiting', 409));
    expect((await POST(req({ lines: LINES }), ctx())).status).toBe(409);
    m.add.mockRejectedValueOnce(new QuoteLockBusy());
    expect((await POST(req({ lines: LINES }), ctx())).status).toBe(409);
    m.add.mockRejectedValueOnce(new Error('SELECT secret'));
    const r500 = await POST(req({ lines: LINES }), ctx());
    expect(r500.status).toBe(500);
    expect(JSON.stringify(await r500.json())).not.toContain('secret');
  });
});
