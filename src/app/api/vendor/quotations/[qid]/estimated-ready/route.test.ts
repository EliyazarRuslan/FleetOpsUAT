import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), set: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/readyReturn', () => ({ setEstimatedReadyAt: m.set }));

import { VendorQuoteError } from '@/server/vendorPortal/lifecycle.input';
import { PATCH } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false };
const req = (body: unknown, headers: Record<string, string> = {}) => new NextRequest('https://fleet.example/api/vendor/quotations/5/estimated-ready', {
  method: 'PATCH',
  headers: { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const ctx = (qid = '5') => ({ params: Promise.resolve({ qid }) });
const BODY = { estimatedReadyAt: '2026-10-25', expectedRevision: 3 };

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.set.mockResolvedValue({ id: 5, estimatedReadyAt: '2026-10-24T16:00:00.000Z' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('PATCH /api/vendor/quotations/[qid]/estimated-ready', () => {
  it('401 without a session; 403 cross-origin', async () => {
    m.verify.mockResolvedValue(null);
    expect((await PATCH(req(BODY), ctx())).status).toBe(401);
    m.verify.mockResolvedValue(principal);
    expect((await PATCH(req(BODY, { origin: 'https://evil.example' }), ctx())).status).toBe(403);
    expect(m.set).not.toHaveBeenCalled();
  });

  it('400 on a bad body; 404 on a bad id', async () => {
    expect((await PATCH(req({ estimatedReadyAt: '2026-10-25' }), ctx())).status).toBe(400);
    expect((await PATCH(req({ ...BODY, expectedRevision: '3' }), ctx())).status).toBe(400);
    expect((await PATCH(req(BODY), ctx('abc'))).status).toBe(404);
    expect(m.set).not.toHaveBeenCalled();
  });

  it('200: delegates with the principal’s vendor', async () => {
    const res = await PATCH(req(BODY), ctx());
    expect(res.status).toBe(200);
    expect((await res.json()).data.id).toBe(5);
    expect(m.set).toHaveBeenCalledWith(
      { vendorId: 'v1', vendorUserId: 'u1', username: 'ahmad', displayName: 'Ahmad' }, 5, BODY,
    );
  });

  it('maps 409/400 and hides unknown errors', async () => {
    m.set.mockRejectedValueOnce(new VendorQuoteError('Quotation changed — reload', 409));
    expect((await PATCH(req(BODY), ctx())).status).toBe(409);
    m.set.mockRejectedValueOnce(new VendorQuoteError('Pick a date from today up to 90 days ahead', 400));
    expect((await PATCH(req(BODY), ctx())).status).toBe(400);
    m.set.mockRejectedValueOnce(new Error('internal'));
    const res = await PATCH(req(BODY), ctx());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('An unexpected error occurred');
  });
});
