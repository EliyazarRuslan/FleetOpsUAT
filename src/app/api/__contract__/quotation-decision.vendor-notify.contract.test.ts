// Every route that decides a QUOTATION approval must fire the vendor decision
// hook (Task 2.11) after the decision succeeded — and never on failure.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  order: [] as string[],
  user: { userId: 9, email: 'cce@gbcr.sg', role: 'super_admin', roles: 'super_admin' } as Record<string, unknown> | null,
  approve: vi.fn(),
  reject: vi.fn(),
  instanceFor: vi.fn(),
  getQuotation: vi.fn(),
  afterQuote: vi.fn(),
  afterWorkflow: vi.fn(),
  rowsAffected: 1,
}));

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: vi.fn(async () => m.user),
  AuthError: class AuthError extends Error { status = 403; },
}));
vi.mock('@/server/workflow', () => ({ approve: m.approve, reject: m.reject, getInstanceForObject: m.instanceFor }));
vi.mock('@/server/workshopQuotations', () => ({
  getQuotationById: m.getQuotation,
  canDecideQuotation: vi.fn(async () => true),
}));
vi.mock('@/app/api/workshop/access', () => ({ canDecideQuotationByPolicy: vi.fn(async () => true) }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}) }));
vi.mock('@/server/db', () => ({ db: { workshopJob: { update: vi.fn(async () => ({})) } } }));
vi.mock('@/server/vendorPortal/notify', () => ({ afterQuotationDecided: m.afterQuote, afterWorkflowDecided: m.afterWorkflow }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const req = {
      input: () => req,
      query: async () => ({ recordset: [{ role: 'super_admin', roles: 'super_admin' }], rowsAffected: [m.rowsAffected] }),
    };
    return req;
  };
  return { getPool: async () => ({ request }), getReadPool: async () => ({ request }), sql: { Int: 'Int', NVarChar: () => 'NVarChar' } };
});
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: vi.fn(async () => ({ email: 'cce@gbcr.sg' })) }));
vi.mock('@/lib/mobile/resolveWebUserId', () => ({ resolveWebUserId: vi.fn(async () => 9) }));

import { POST as wsApprove } from '../workshop/quotations/[qid]/approve/route';
import { POST as wsReject } from '../workshop/quotations/[qid]/reject/route';
import { POST as wfApprove } from '../workflow/instances/[id]/approve/route';
import { POST as wfReject } from '../workflow/instances/[id]/reject/route';
import { POST as mApprove } from '../mobile/workflow/instances/[id]/approve/route';
import { POST as mReject } from '../mobile/workflow/instances/[id]/reject/route';

const req = (body: unknown) => new NextRequest('http://localhost/api/x', {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
});
const qid = { params: Promise.resolve({ qid: '5' }) };
const iid = { params: Promise.resolve({ id: '11' }) };
const INSTANCE = (status: string) => ({ id: 11, objectType: 'QUOTATION', objectId: '5', status });
const QUOTE = { id: 5, quotationRef: 'Q-1', vehicleRegno: 'SGX1', totalAmount: 100, status: 'PENDING', workshopJobId: 'wj-1', assignedApprover: null };

beforeEach(() => {
  vi.clearAllMocks();
  m.order.length = 0;
  m.rowsAffected = 1;
  m.getQuotation.mockResolvedValue(QUOTE);
  m.instanceFor.mockResolvedValue({ id: 11 });
  m.approve.mockImplementation(async () => { m.order.push('engine'); return { success: true, data: INSTANCE('approved') }; });
  m.reject.mockImplementation(async () => { m.order.push('engine'); return { success: true, data: INSTANCE('rejected') }; });
  m.afterQuote.mockImplementation(async () => { m.order.push('hook'); });
  m.afterWorkflow.mockImplementation(async () => { m.order.push('hook'); });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('workshop quotation decide routes', () => {
  it('approve (engine) fires afterQuotationDecided after success', async () => {
    const res = await wsApprove(req({}), qid);
    expect(res.status).toBe(200);
    expect(m.afterQuote).toHaveBeenCalledWith(5, 'APPROVED');
    expect(m.order).toEqual(['engine', 'hook']);
  });

  it('reject (engine) passes the reason', async () => {
    const res = await wsReject(req({ reason: 'Too high' }), qid);
    expect(res.status).toBe(200);
    expect(m.afterQuote).toHaveBeenCalledWith(5, 'REJECTED', 'Too high');
    expect(m.order).toEqual(['engine', 'hook']);
  });

  it('engine failure → no hook', async () => {
    m.approve.mockResolvedValue({ success: false, error: 'This item is already approved' });
    m.reject.mockResolvedValue({ success: false, error: 'This item is already rejected' });
    expect((await wsApprove(req({}), qid)).status).toBe(409);
    expect((await wsReject(req({ reason: 'x' }), qid)).status).toBe(409);
    expect(m.afterQuote).not.toHaveBeenCalled();
  });

  it('legacy inline path fires the hook on success only', async () => {
    m.instanceFor.mockResolvedValue(null);
    expect((await wsApprove(req({}), qid)).status).toBe(200);
    expect((await wsReject(req({ reason: 'No' }), qid)).status).toBe(200);
    expect(m.afterQuote).toHaveBeenNthCalledWith(1, 5, 'APPROVED');
    expect(m.afterQuote).toHaveBeenNthCalledWith(2, 5, 'REJECTED', 'No');
    m.afterQuote.mockClear();
    m.rowsAffected = 0;
    expect((await wsApprove(req({}), qid)).status).toBe(409);
    expect(m.afterQuote).not.toHaveBeenCalled();
  });

  it('a rejecting hook never fails the response', async () => {
    m.afterQuote.mockRejectedValue(new Error('boom'));
    expect((await wsApprove(req({}), qid)).status).toBe(200);
  });
});

describe('generic workflow decide routes (web + mobile)', () => {
  it.each([
    ['web approve', () => wfApprove(req({}), iid), undefined],
    ['web reject', () => wfReject(req({ reason: 'Too high' }), iid), 'Too high'],
    ['mobile approve', () => mApprove(req({}), iid), undefined],
    ['mobile reject', () => mReject(req({ reason: 'Too high' }), iid), 'Too high'],
  ])('%s fires afterWorkflowDecided with the decided instance after success', async (_n, call, reason) => {
    const res = await call();
    expect(res.status).toBe(200);
    const [instance, passed] = m.afterWorkflow.mock.calls[0];
    expect(instance).toMatchObject({ objectType: 'QUOTATION', objectId: '5' });
    expect(passed).toBe(reason);
    expect(m.order).toEqual(['engine', 'hook']);
  });

  it.each([
    ['web approve', () => wfApprove(req({}), iid)],
    ['web reject', () => wfReject(req({ reason: 'x' }), iid)],
    ['mobile approve', () => mApprove(req({}), iid)],
    ['mobile reject', () => mReject(req({ reason: 'x' }), iid)],
  ])('%s: engine failure → no hook', async (_n, call) => {
    m.approve.mockResolvedValue({ success: false, error: 'This item is already approved' });
    m.reject.mockResolvedValue({ success: false, error: 'This item is already rejected' });
    expect((await call()).status).toBe(409);
    expect(m.afterWorkflow).not.toHaveBeenCalled();
  });
});
