import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  }
  class ReleaseError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  }
  return { AuthError, ReleaseError, requireModuleAction: vi.fn(), assignVendor: vi.fn(), logActionAudit: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/vendorPortal/release', () => ({ assignVendor: m.assignVendor, ReleaseError: m.ReleaseError }));

import { PATCH } from './route';

const STAFF = { userId: 7, email: 'cce@gb.com', role: 'cce' };
const ctx = { params: Promise.resolve({ id: 'wj-1' }) };

function req(body: unknown, origin = 'http://localhost') {
  return new NextRequest('http://localhost/api/workshop/wj-1/vendor', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', host: 'localhost', origin },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(STAFF);
  m.assignVendor.mockResolvedValue({ kind: 'RELEASED', quotationId: 9, vendorId: 'v-1' });
  m.logActionAudit.mockResolvedValue(undefined);
});

describe('PATCH /api/workshop/[id]/vendor', () => {
  it('assigns the vendor as the acting user and audits it', async () => {
    const res = await PATCH(req({ vendorId: 'v-1' }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ kind: 'RELEASED', quotationId: 9, vendorId: 'v-1' });
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'workshop', 'status-change', expect.anything());
    expect(m.assignVendor).toHaveBeenCalledWith({ workshopJobId: 'wj-1', vendorId: 'v-1', actorUserId: 7 });
    expect(m.logActionAudit).toHaveBeenCalledWith(STAFF, expect.objectContaining({ recordId: 'wj-1', newValue: 'v-1' }));
  });

  it('403s a cross-origin request before any auth or write', async () => {
    const res = await PATCH(req({ vendorId: 'v-1' }, 'https://evil.example'), ctx);
    expect(res.status).toBe(403);
    expect(m.requireModuleAction).not.toHaveBeenCalled();
    expect(m.assignVendor).not.toHaveBeenCalled();
  });

  it('400s a missing vendorId', async () => {
    expect((await PATCH(req({}), ctx)).status).toBe(400);
    expect(m.assignVendor).not.toHaveBeenCalled();
  });

  it('maps permission refusals', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Forbidden', 403));
    expect((await PATCH(req({ vendorId: 'v-1' }), ctx)).status).toBe(403);
  });

  it.each([[404, 'Workshop vendor not found'], [409, 'Quote already submitted — cannot change the vendor']])(
    'maps ReleaseError %i', async (status, message) => {
      m.assignVendor.mockRejectedValue(new m.ReleaseError(message, status));
      const res = await PATCH(req({ vendorId: 'v-1' }), ctx);
      expect(res.status).toBe(status);
      expect((await res.json()).error).toBe(message);
      expect(m.logActionAudit).not.toHaveBeenCalled();
    },
  );

  it('500s (logged) on an unexpected failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.assignVendor.mockRejectedValue(new Error('db down'));
    expect((await PATCH(req({ vendorId: 'v-1' }), ctx)).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
