import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  }
  return {
    AuthError,
    getUserFromRequest: vi.fn(),
    requireModuleAction: vi.fn(),
    logActionAudit: vi.fn(),
    hasSchema: vi.fn(),
    listInvoices: vi.fn(),
    requestInvoice: vi.fn(),
    invoicingUnavailable: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError, getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({ pool: 'read' }) }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/limoInvoice/schema', () => ({ hasLimoInvoiceSchema: m.hasSchema, MISSING_LIMO_INVOICE_SCHEMA: 'not set up' }));
vi.mock('@/server/limoInvoice/service', () => ({ requestInvoice: m.requestInvoice, invoicingUnavailable: m.invoicingUnavailable }));
vi.mock('@/server/limoInvoice/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/limoInvoice/store')>()),
  listInvoices: m.listInvoices,
}));

import { GET, POST } from './route';

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';
const USER = { userId: 7, email: 'cce@example.test', role: 'cce' };
const URL = 'http://localhost/api/limousine/mx-invoices';

const ROW = {
  id: '7', job_kind: 'LIMOUSINE', job_id: JOB_ID.toUpperCase(), job_code: 'L7P0AAH', external_ref: 'L7P0AAH', mx_customer: 'C00000430',
  expected_pretax: 487.5, status: 'SENT', attempts: 1, last_error: null, mx_sales_order: 'SO1228317', mx_invoice: 'CXI00191502', mx_invoice_status: 'REVIEWED',
  mx_pretax: 487.5, mx_gst: 43.88, mx_total: 531.38, amount_matches: true, requested_at: new Date('2026-12-14T03:00:00Z'), sent_at: new Date('2026-12-14T03:01:00Z'),
};
const SUMMARY = { kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', status: 'QUEUED', mxCustomer: 'C00000430', expectedPreTax: '487.50' };

const BODY = { kind: 'LIMOUSINE', jobId: JOB_ID, total: '487.50' };

const get = () => new NextRequest(URL);
const post = (body: unknown) => new NextRequest(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue(USER);
  m.requireModuleAction.mockResolvedValue(USER);
  m.logActionAudit.mockResolvedValue(undefined);
  m.hasSchema.mockResolvedValue(true);
  m.listInvoices.mockResolvedValue([ROW]);
  m.invoicingUnavailable.mockReturnValue(null);
  m.requestInvoice.mockResolvedValue({ ok: true, invoice: SUMMARY, queued: 'new' });
});

describe('GET /api/limousine/mx-invoices', () => {
  it('rejects a caller who is not logged in', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const res = await GET(get());
    expect(res.status).toBe(401);
    expect(m.listInvoices).not.toHaveBeenCalled();
  });

  it('lists every invoice in the wire shape', async () => {
    const res = await GET(get());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.unavailable).toBeNull();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ kind: 'LIMOUSINE', jobId: JOB_ID, status: 'SENT', invoiceNo: 'CXI00191502', salesOrder: 'SO1228317', amountMatches: true });
    // The saved request (with the customer's charges) never leaves the server.
    expect(JSON.stringify(body)).not.toContain('request_json');
  });

  it('answers an empty list, not an error, before the tables exist', async () => {
    m.hasSchema.mockResolvedValue(false);
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: [], unavailable: 'not set up' });
    expect(m.listInvoices).not.toHaveBeenCalled();
  });

  it('says why invoicing is unavailable while still listing what exists', async () => {
    m.invoicingUnavailable.mockReturnValue('switched off');
    const body = await (await GET(get())).json();
    expect(body.unavailable).toBe('switched off');
    expect(body.data).toHaveLength(1);
  });

  it('hides the database error from the caller', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.listInvoices.mockRejectedValue(new Error('Login failed for user sa'));
    const res = await GET(get());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('sa');
    spy.mockRestore();
  });
});

describe('POST /api/limousine/mx-invoices', () => {
  it('asks Access Control for the sensitive bookings · invoice action', async () => {
    await POST(post(BODY));
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'bookings', 'invoice', { legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service'] });
  });

  it('refuses a caller without the action and queues nothing', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(post(BODY));
    expect(res.status).toBe(403);
    expect(m.requestInvoice).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown kind', { kind: 'RENTAL', jobId: JOB_ID, total: '487.50' }],
    ['a job id that is not a uuid', { kind: 'LIMOUSINE', jobId: "1'; DROP TABLE bookings;--", total: '487.50' }],
    ['a missing job id', { kind: 'CHAUFFEUR', total: '487.50' }],
    ['no confirmed total', { kind: 'LIMOUSINE', jobId: JOB_ID }],
    ['a total that is not a 2-decimal amount', { kind: 'LIMOUSINE', jobId: JOB_ID, total: '487.5' }],
    ['a negative total', { kind: 'LIMOUSINE', jobId: JOB_ID, total: '-10.00' }],
    ['a body that is not JSON', '{not json'],
  ])('rejects %s', async (_name, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(m.requestInvoice).not.toHaveBeenCalled();
  });

  it('refuses a request that is not JSON — a form on another page cannot create an invoice', async () => {
    const res = await POST(new NextRequest(URL, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(BODY) }));
    expect(res.status).toBe(415);
    expect(m.requestInvoice).not.toHaveBeenCalled();
  });

  it('queues the invoice as the acting user and audits it', async () => {
    const res = await POST(post(BODY));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: SUMMARY, queued: 'new' });
    expect(m.requestInvoice).toHaveBeenCalledWith('LIMOUSINE', JOB_ID, 7, '487.50');
    expect(m.logActionAudit).toHaveBeenCalledWith(USER, expect.objectContaining({
      action: 'CREATE', module: 'bookings', recordId: JOB_ID,
      summary: 'Requested Maximo invoice for limousine job #L7P0AAH — S$487.50 before GST, customer C00000430',
    }));
  });

  it('audits a retry as a retry', async () => {
    m.requestInvoice.mockResolvedValue({ ok: true, invoice: { ...SUMMARY, kind: 'CHAUFFEUR' }, queued: 'retry' });
    await POST(post({ ...BODY, kind: 'CHAUFFEUR' }));
    expect(m.logActionAudit.mock.calls[0][1].summary).toMatch(/^Retried Maximo invoice for chauffeur job/);
  });

  it('does not audit a repeat click on an invoice that already exists', async () => {
    m.requestInvoice.mockResolvedValue({ ok: true, invoice: SUMMARY, queued: 'already' });
    const res = await POST(post(BODY));
    expect(res.status).toBe(200);
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it.each([404, 409, 422, 503] as const)('passes a %i refusal through with its reason', async (status) => {
    m.requestInvoice.mockResolvedValue({ ok: false, status, error: 'cannot' });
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
    await Promise.resolve();
    spy.mockRestore();
  });

  it('hides an unexpected error from the caller', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.requestInvoice.mockRejectedValue(new Error('ECONNRESET 10.0.0.5'));
    const res = await POST(post(BODY));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to create the invoice' });
    spy.mockRestore();
  });
});
