import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), getQuotation: vi.fn(), instance: vi.fn(), approve: vi.fn(), query: vi.fn(),
  audit: vi.fn(), notify: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.user,
  AuthError: class AuthError extends Error { status = 401; },
}));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: () => r, query: m.query };
    return r;
  };
  return { getPool: vi.fn(async () => ({ request })), sql: { Int: 'Int' } };
});
vi.mock('@/server/db', () => ({ db: { workshopJob: { update: vi.fn() } } }));
vi.mock('@/server/workshopQuotations', () => ({ getQuotationById: m.getQuotation, canDecideQuotation: vi.fn() }));
vi.mock('../../../access', () => ({ canDecideQuotationByPolicy: vi.fn() }));
vi.mock('@/server/workflow', () => ({ getInstanceForObject: m.instance, approve: m.approve }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));
vi.mock('@/server/vendorPortal/notify', () => ({ afterQuotationDecided: m.notify }));
vi.mock('@/server/vendorPortal/reconcile', () => ({ routeStuckVendorQuote: vi.fn() }));

import { POST } from './route';

const QUOTE = { id: 12, quotationRef: 'Q-1', vehicleRegno: 'SGP1A', totalAmount: 100, status: 'PENDING', workshopJobId: 'wj-1' };
const req = (body?: string) => new NextRequest('https://fleet.example/api/workshop/quotations/12/approve', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body,
});
const ctx = { params: Promise.resolve({ qid: '12' }) };

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ userId: 3, role: 'cce', roles: ['cce'] });
  m.getQuotation.mockResolvedValue(QUOTE);
  m.instance.mockResolvedValue({ id: 77 });
  m.approve.mockResolvedValue({ success: true, data: {} });
  m.query.mockResolvedValue({ recordset: [{ revision: 2 }] });
  m.audit.mockResolvedValue(undefined);
  m.notify.mockResolvedValue(undefined);
});

describe('POST /api/workshop/quotations/[qid]/approve — revision binding', () => {
  it('approves the open instance when the reviewed revision is still current', async () => {
    const res = await POST(req(JSON.stringify({ expectedRevision: 2 })), ctx);
    expect(res.status).toBe(200);
    expect(m.approve).toHaveBeenCalledWith(expect.objectContaining({ instanceId: 77 }));
  });

  it('refuses with 409 and never calls the engine when the vendor amended since review', async () => {
    m.query.mockResolvedValue({ recordset: [{ revision: 3 }] });
    const res = await POST(req(JSON.stringify({ expectedRevision: 2 })), ctx);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/changed this quote after you opened it/) });
    expect(m.approve).not.toHaveBeenCalled();
  });

  it('reads the revision after resolving the instance (amend cancels before it bumps)', async () => {
    await POST(req(JSON.stringify({ expectedRevision: 2 })), ctx);
    expect(m.instance.mock.invocationCallOrder[0]).toBeLessThan(m.query.mock.invocationCallOrder[0]);
  });

  it('keeps the unbound behaviour for callers that send no body', async () => {
    const res = await POST(req(), ctx);
    expect(res.status).toBe(200);
    expect(m.query).not.toHaveBeenCalled();
    expect(m.approve).toHaveBeenCalledOnce();
  });

  it.each(['{"expectedRevision":0}', '{"expectedRevision":"2"}', '{"other":1}', 'not json'])('rejects a malformed body %s with 400', async (body) => {
    const res = await POST(req(body), ctx);
    expect(res.status).toBe(400);
    expect(m.approve).not.toHaveBeenCalled();
  });
});
