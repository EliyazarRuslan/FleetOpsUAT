// POST send against the REAL permission engine; session, permission rows,
// mailer status and the send service are stubbed.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getPermissionMap: vi.fn(),
  send: vi.fn(),
  schema: vi.fn(async () => true),
  mailerEnabled: true,
  rate: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: m.getUserFromRequest,
}));
vi.mock('@/server/fieldPermissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/fieldPermissions')>()),
  getPermissionMap: m.getPermissionMap,
}));
vi.mock('@/lib/mailer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mailer')>()),
  getMailerStatus: () => ({ enabled: m.mailerEnabled }),
}));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate }));
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.schema }));
vi.mock('@/server/vendorPortal/customerEmail', () => ({ sendCustomerQuotation: m.send }));

import { POST } from './route';
import { QuotationDocumentError } from '@/server/vendorPortal/quotationDocument';

const V2_MARKER = '__system__::__policy__::v2';
const GRANT = 'cce::workshop::__action__:quotation:send-customer';
const BODY = { to: ['customer@acme.com'], variant: 'CUSTOMER' };

function req(body: unknown = BODY, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/workshop/quotations/5/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const ctx = (qid = '5') => ({ params: Promise.resolve({ qid }) });

function as(roles: string[], perms = new Map<string, boolean>()) {
  m.getUserFromRequest.mockResolvedValue({ userId: 9, email: 'cce@gb.com', role: roles[0], roles, branchId: null });
  m.getPermissionMap.mockResolvedValue(perms);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.mailerEnabled = true;
  m.schema.mockResolvedValue(true);
  m.rate.mockResolvedValue({ allowed: true, remaining: 19, resetIn: 0, justTripped: false });
  m.send.mockResolvedValue({ messageId: 'm1', accepted: ['customer@acme.com'], rejected: [] });
});

describe('POST send — auth', () => {
  it.each([['ccr'], ['workshop_staff'], ['customer_service'], ['branch_manager']])('legacy %s → 403', async (role) => {
    as([role]);
    expect((await POST(req(), ctx())).status).toBe(403);
    expect(m.send).not.toHaveBeenCalled();
  });
  it.each([['cce'], ['manager'], ['super_admin']])('legacy %s → 200', async (role) => {
    as([role]);
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { messageId: 'm1', accepted: ['customer@acme.com'], rejected: [] } });
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ userId: 9 }), 5, BODY);
  });
  it('v2 without the grant → 403; with it → 200', async () => {
    as(['cce'], new Map([[V2_MARKER, true], ['cce::workshop::__module__', true]]));
    expect((await POST(req(), ctx())).status).toBe(403);
    as(['cce'], new Map([[V2_MARKER, true], [GRANT, true]]));
    expect((await POST(req(), ctx())).status).toBe(200);
  });
  it('cross-origin → 403 before auth', async () => {
    as(['cce']);
    expect((await POST(req(BODY, { origin: 'https://evil.example' }), ctx())).status).toBe(403);
    expect(m.getUserFromRequest).not.toHaveBeenCalled();
  });
});

describe('POST send — validation', () => {
  beforeEach(() => as(['cce']));
  it.each([
    ['no recipients', { to: [], variant: 'CUSTOMER' }],
    ['6 recipients', { to: Array.from({ length: 6 }, (_, i) => `a${i}@x.com`), variant: 'CUSTOMER' }],
    ['6 cc', { to: ['a@x.com'], cc: Array.from({ length: 6 }, (_, i) => `c${i}@x.com`), variant: 'CUSTOMER' }],
    ['bad email', { to: ['not-an-email'], variant: 'CUSTOMER' }],
    ['header injection in to', { to: ['a@x.com\r\nBcc: evil@x.com'], variant: 'CUSTOMER' }],
    ['header injection in cc', { to: ['a@x.com'], cc: ['b@x.com\nX: y'], variant: 'CUSTOMER' }],
    ['display-name form', { to: ['"Evil" <a@x.com>'], variant: 'CUSTOMER' }],
    ['VENDOR_COST not sendable', { to: ['a@x.com'], variant: 'VENDOR_COST' }],
    ['missing variant', { to: ['a@x.com'] }],
    ['message too long', { to: ['a@x.com'], variant: 'NO_PRICES', message: 'x'.repeat(2001) }],
    ['unknown key', { to: ['a@x.com'], variant: 'NO_PRICES', bcc: ['z@x.com'] }],
  ])('%s → 400', async (_label, body) => {
    expect((await POST(req(body), ctx())).status).toBe(400);
    expect(m.send).not.toHaveBeenCalled();
  });
  it('malformed JSON → 400; non-JSON → 415; bad qid → 400', async () => {
    expect((await POST(req('{x'), ctx())).status).toBe(400);
    expect((await POST(req(BODY, { 'content-type': 'text/plain' }), ctx())).status).toBe(415);
    expect((await POST(req(), ctx('nope'))).status).toBe(400);
  });
  it('2000-char message, 5 to + 5 cc accepted', async () => {
    const body = {
      to: Array.from({ length: 5 }, (_, i) => `a${i}@x.com`), cc: Array.from({ length: 5 }, (_, i) => `c${i}@x.com`),
      message: 'x'.repeat(2000), variant: 'NO_PRICES',
    };
    expect((await POST(req(body), ctx())).status).toBe(200);
  });
});

describe('POST send — outcomes', () => {
  beforeEach(() => as(['cce']));
  it('mailer not configured → 503', async () => {
    m.mailerEnabled = false;
    const res = await POST(req(), ctx());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ success: false, error: 'Email is not set up' });
    expect(m.send).not.toHaveBeenCalled();
  });
  it('rate limited per user → 429', async () => {
    m.rate.mockResolvedValue({ allowed: false, remaining: 0, resetIn: 1000, justTripped: true });
    expect((await POST(req(), ctx())).status).toBe(429);
    expect(m.rate).toHaveBeenCalledWith('quotation-send:9', { max: 20, windowMs: 3_600_000 });
  });
  it('unpriced CUSTOMER → 409 passed through', async () => {
    m.send.mockRejectedValue(new QuotationDocumentError('Set the markup on every line first', 409));
    expect((await POST(req(), ctx())).status).toBe(409);
  });
  it('SMTP failure → generic 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.send.mockRejectedValue(new Error('535 auth failed for secret-user'));
    const res = await POST(req(), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to send the quotation' });
    spy.mockRestore();
  });
});
