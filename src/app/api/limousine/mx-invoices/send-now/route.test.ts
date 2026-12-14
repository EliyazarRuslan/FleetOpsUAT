import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  }
  return { AuthError, requireModuleAction: vi.fn(), logActionAudit: vi.fn(), sendInvoiceNow: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/limoInvoice/service', () => ({ sendInvoiceNow: m.sendInvoiceNow }));

import { POST } from './route';

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';
const USER = { userId: 7, email: 'cce@example.test', role: 'cce' };
const URL = 'http://localhost/api/limousine/mx-invoices/send-now';
const SUMMARY = { kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', status: 'QUEUED', mxCustomer: 'C00000430', expectedPreTax: '487.50', attempts: 4 };
const BODY = { kind: 'LIMOUSINE', jobId: JOB_ID };

const post = (body: unknown) => new NextRequest(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(USER);
  m.logActionAudit.mockResolvedValue(undefined);
  m.sendInvoiceNow.mockResolvedValue({ ok: true, hurried: true, invoice: SUMMARY });
});

describe('POST /api/limousine/mx-invoices/send-now', () => {
  it('asks Access Control for the same sensitive action that creates an invoice', async () => {
    await POST(post(BODY));
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'bookings', 'invoice', { legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service'] });
  });

  it('refuses a caller without the action and hurries nothing', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(post(BODY));
    expect(res.status).toBe(403);
    expect(m.sendInvoiceNow).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown kind', { kind: 'RENTAL', jobId: JOB_ID }],
    ['a job id that is not a uuid', { kind: 'LIMOUSINE', jobId: "1'; DROP TABLE bookings;--" }],
    ['a missing job id', { kind: 'CHAUFFEUR' }],
    ['a body that is not JSON', '{not json'],
  ])('rejects %s', async (_name, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(m.sendInvoiceNow).not.toHaveBeenCalled();
  });

  it('refuses a request that is not JSON — a form on another page cannot send one', async () => {
    const res = await POST(new NextRequest(URL, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(BODY) }));
    expect(res.status).toBe(415);
    expect(m.sendInvoiceNow).not.toHaveBeenCalled();
  });

  it('hurries the waiting invoice and audits who did', async () => {
    const res = await POST(post(BODY));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: SUMMARY });
    expect(m.sendInvoiceNow).toHaveBeenCalledWith('LIMOUSINE', JOB_ID);
    expect(m.logActionAudit).toHaveBeenCalledWith(USER, expect.objectContaining({
      action: 'UPDATE', module: 'bookings', recordTable: 'fc_limousine_mx_invoices', recordId: JOB_ID,
      summary: 'Sent the queued Maximo invoice for limousine job #L7P0AAH now, ahead of its retry (try 5)',
    }));
  });

  it('names a chauffeur job as one in the audit', async () => {
    await POST(post({ ...BODY, kind: 'CHAUFFEUR' }));
    expect(m.logActionAudit.mock.calls[0][1].summary).toMatch(/for chauffeur job #L7P0AAH now/);
  });

  it('does not audit a click on an invoice that was already on its way', async () => {
    m.sendInvoiceNow.mockResolvedValue({ ok: true, hurried: false, invoice: SUMMARY });
    const res = await POST(post(BODY));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: SUMMARY });
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it.each([404, 409, 503] as const)('passes a %i refusal through with its reason, unaudited', async (status) => {
    m.sendInvoiceNow.mockResolvedValue({ ok: false, status, error: 'cannot' });
    const res = await POST(post(BODY));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ success: false, error: 'cannot' });
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('still answers when the audit log fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.logActionAudit.mockRejectedValue(new Error('audit down'));
    const res = await POST(post(BODY));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith('[limousine mx-invoices send-now POST] audit failed:', expect.any(Error)));
    spy.mockRestore();
  });

  it('hides an unexpected error from the caller', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.sendInvoiceNow.mockRejectedValue(new Error('ECONNRESET 10.0.0.5'));
    const res = await POST(post(BODY));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to send the invoice now' });
    spy.mockRestore();
  });
});
