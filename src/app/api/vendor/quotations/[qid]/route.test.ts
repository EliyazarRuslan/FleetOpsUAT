import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ verify: vi.fn(), draft: vi.fn(), submit: vi.fn(), amend: vi.fn(), withdraw: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
}));
vi.mock('@/server/vendorPortal/lifecycle', () => ({
  saveDraft: m.draft, submitQuote: m.submit, amendQuote: m.amend, withdrawQuote: m.withdraw,
}));

import { VendorQuoteError } from '@/server/vendorPortal/lifecycle.input';
import { QuoteLockBusy } from '@/server/vendorPortal/lifecycle.lock';
import { PATCH } from './route';

const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const ACTOR = { vendorId: 'v1', vendorUserId: 'u1', username: 'ahmad', displayName: 'Ahmad' };
const principal = { ...ACTOR, mustChangePassword: false };
const LINES = [{ itemType: 'PARTS', description: 'Bumper', quantity: 1, unitPrice: 250 }];
const req = (body: unknown, headers: Record<string, string> = {}) => new NextRequest('https://fleet.example/api/vendor/quotations/12', {
  method: 'PATCH',
  headers: { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json', 'idempotency-key': KEY, ...headers },
  body: JSON.stringify(body),
});
const ctx = (qid = '12') => ({ params: Promise.resolve({ qid }) });
const submit = { action: 'submit', lines: LINES, expectedRevision: 1 };

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  for (const fn of [m.draft, m.submit, m.amend, m.withdraw]) fn.mockResolvedValue({ id: 12, revision: 2 });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('PATCH /api/vendor/quotations/[qid]', () => {
  it('401 without a session; 503 when the portal is off; 403 cross-origin', async () => {
    m.verify.mockResolvedValue(null);
    expect((await PATCH(req(submit), ctx())).status).toBe(401);
    m.verify.mockResolvedValue(principal);
    expect((await PATCH(req(submit, { origin: 'https://evil.example' }), ctx())).status).toBe(403);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await PATCH(req(submit), ctx())).status).toBe(503);
    expect(m.submit).not.toHaveBeenCalled();
  });

  it('400 on bad bodies; Idempotency-Key required except for draft; 404 bad id; 415 non-JSON', async () => {
    expect((await PATCH(req({ action: 'approve', expectedRevision: 1 }), ctx())).status).toBe(400);
    expect((await PATCH(req({ ...submit, expectedRevision: -1 }), ctx())).status).toBe(400);
    expect((await PATCH(req({ ...submit, vendorId: 'v2' }), ctx())).status).toBe(400);
    expect((await PATCH(req({ action: 'withdraw', lines: LINES, expectedRevision: 1 }), ctx())).status).toBe(400);
    for (const action of ['submit', 'amend', 'withdraw']) {
      const body = action === 'withdraw' ? { action, expectedRevision: 1 } : { ...submit, action };
      expect((await PATCH(req(body, { 'idempotency-key': 'nope' }), ctx())).status).toBe(400);
    }
    expect((await PATCH(req(submit), ctx('abc'))).status).toBe(404);
    expect((await PATCH(req(submit, { 'content-type': 'text/plain' }), ctx())).status).toBe(415);
    for (const fn of [m.draft, m.submit, m.amend, m.withdraw]) expect(fn).not.toHaveBeenCalled();
    const draft = await PATCH(req({ action: 'draft', lines: [], expectedRevision: 1 }, { 'idempotency-key': '' }), ctx());
    expect(draft.status).toBe(200);
  });

  it('dispatches each action with the principal’s vendor and parsed qid', async () => {
    await PATCH(req({ action: 'draft', lines: LINES, expectedRevision: 1 }), ctx());
    expect(m.draft).toHaveBeenCalledWith(ACTOR, 12, { lines: LINES, expectedRevision: 1 });
    await PATCH(req({ ...submit, notes: 'n' }), ctx());
    expect(m.submit).toHaveBeenCalledWith(ACTOR, 12, { lines: LINES, expectedRevision: 1, notes: 'n', idempotencyKey: KEY });
    await PATCH(req({ ...submit, action: 'amend' }), ctx());
    expect(m.amend).toHaveBeenCalledWith(ACTOR, 12, { lines: LINES, expectedRevision: 1, notes: undefined, idempotencyKey: KEY });
    const res = await PATCH(req({ action: 'withdraw', expectedRevision: 3, reason: 'Wrong car' }), ctx());
    expect(m.withdraw).toHaveBeenCalledWith(ACTOR, 12, { expectedRevision: 3, reason: 'Wrong car', idempotencyKey: KEY });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { id: 12, revision: 2 } });
  });

  it('404 for another vendor’s quote; maps 409/400/busy; unknown → generic 500', async () => {
    m.submit.mockRejectedValueOnce(new VendorQuoteError('Quote not found', 404));
    expect((await PATCH(req(submit), ctx('99'))).status).toBe(404);
    m.submit.mockRejectedValueOnce(new VendorQuoteError('Quotation changed — reload', 409));
    expect((await PATCH(req(submit), ctx())).status).toBe(409);
    m.submit.mockRejectedValueOnce(new VendorQuoteError('Check the quote lines: line 1', 400));
    expect((await PATCH(req(submit), ctx())).status).toBe(400);
    m.submit.mockRejectedValueOnce(new QuoteLockBusy());
    expect((await PATCH(req(submit), ctx())).status).toBe(409);
    m.submit.mockRejectedValueOnce(new Error('SELECT secret'));
    const r500 = await PATCH(req(submit), ctx());
    expect(r500.status).toBe(500);
    expect(JSON.stringify(await r500.json())).not.toContain('secret');
  });
});
