import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  getQuotation: vi.fn(),
  canDecide: vi.fn(),
  policy: vi.fn(),
  instance: vi.fn(),
  query: vi.fn(),
  jobUpdate: vi.fn(),
  audit: vi.fn(),
  notify: vi.fn(),
  routeStuck: vi.fn(),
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
  return { getPool: vi.fn(async () => ({ request })), sql: { Int: 'Int', NVarChar: () => 'NVarChar' } };
});
vi.mock('@/server/db', () => ({ db: { workshopJob: { update: m.jobUpdate } } }));
vi.mock('@/server/workshopQuotations', () => ({ getQuotationById: m.getQuotation, canDecideQuotation: m.canDecide }));
vi.mock('../../access', () => ({ canDecideQuotationByPolicy: m.policy }));
vi.mock('@/server/workflow', () => ({ getInstanceForObject: m.instance, approve: vi.fn(), reject: vi.fn() }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));
vi.mock('@/server/vendorPortal/notify', () => ({ afterQuotationDecided: m.notify }));
vi.mock('@/server/vendorPortal/reconcile', () => ({ routeStuckVendorQuote: m.routeStuck }));

import { POST as approve } from './approve/route';
import { POST as reject } from './reject/route';

const QUOTE = {
  id: 12, quotationRef: 'Q-1', vehicleRegno: 'SGP1A', totalAmount: 100, status: 'PENDING',
  assignedApprover: null, workshopJobId: 'wj-1',
};
const req = (path: string, body?: unknown) => new NextRequest(`https://fleet.example/api/workshop/quotations/12/${path}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});
const ctx = { params: Promise.resolve({ qid: '12' }) };
const updates = () => m.query.mock.calls.filter(([q]) => String(q).includes('UPDATE quotations'));

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ userId: 3, role: 'cce', roles: ['cce'] });
  m.getQuotation.mockResolvedValue(QUOTE);
  m.canDecide.mockResolvedValue(true);
  m.instance.mockResolvedValue(null);
  m.query.mockResolvedValue({ rowsAffected: [1], recordset: [] });
  m.jobUpdate.mockResolvedValue({});
  m.audit.mockResolvedValue(undefined);
  m.notify.mockResolvedValue(undefined);
  m.routeStuck.mockResolvedValue(false);
});

describe.each([
  ['approve', () => approve(req('approve'), ctx)],
  ['reject', () => reject(req('reject', { reason: 'Too expensive' }), ctx)],
])('legacy fallback — %s', (_name, call) => {
  it('a vendor quote without an instance is routed, answers 409 and never runs the inline UPDATE', async () => {
    m.routeStuck.mockResolvedValue(true);
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'This vendor quote is still being routed for approval — try again in a minute' });
    expect(m.routeStuck).toHaveBeenCalledWith(12);
    expect(updates()).toHaveLength(0);
    expect(m.jobUpdate).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('a legacy quote is decided inline exactly as before', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.routeStuck).toHaveBeenCalledWith(12);
    expect(updates()).toHaveLength(1);
    expect(m.jobUpdate).toHaveBeenCalledOnce();
  });

  it('does not consult the vendor router for a non-PENDING quote', async () => {
    m.getQuotation.mockResolvedValue({ ...QUOTE, status: 'APPROVED' });
    const res = await call();
    expect(res.status).toBe(409);
    expect(m.routeStuck).not.toHaveBeenCalled();
    expect(updates()).toHaveLength(0);
  });
});
