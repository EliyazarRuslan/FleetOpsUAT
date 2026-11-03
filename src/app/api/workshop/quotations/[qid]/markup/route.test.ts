// PATCH markup against the REAL permission engine (accessControl +
// fieldPermissions verdict logic); only permission rows, the session and the
// service are stubbed.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getPermissionMap: vi.fn(),
  setQuotationMarkup: vi.fn(),
  schema: vi.fn(async () => true),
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
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.schema }));
vi.mock('@/server/vendorPortal/markup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/markup')>()),
  setQuotationMarkup: m.setQuotationMarkup,
}));

import { PATCH } from './route';
import { MarkupError, MARKUP_MSG } from '@/server/vendorPortal/markup';

const V2_MARKER = '__system__::__policy__::v2';
const GRANT = 'cce::workshop::__action__:quotation:set-markup';
const VIEW = 'cce::workshop::__module__';

const LINES = [{ itemId: 11, factor: 1.5 }];

function req(body: unknown = { lines: LINES }, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/workshop/quotations/5/markup', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const ctx = (qid = '5') => ({ params: Promise.resolve({ qid }) });

function as(roles: string[], perms = new Map<string, boolean>()) {
  m.getUserFromRequest.mockResolvedValue({ userId: 9, email: 'x@gb.com', role: roles[0], roles, branchId: null });
  m.getPermissionMap.mockResolvedValue(perms);
}

const PRICING = { items: [], vendorTotals: { subtotal: 0, taxAmount: 0, totalAmount: 0 }, customerTotals: null, margin: null };

beforeEach(() => {
  vi.clearAllMocks();
  m.schema.mockResolvedValue(true);
  m.setQuotationMarkup.mockResolvedValue(PRICING);
});

describe('PATCH markup — auth (legacy permission mode)', () => {
  it.each([['ccr'], ['srt'], ['workshop_staff'], ['customer_service'], ['traffic_controller']])('%s → 403', async (role) => {
    as([role]);
    const res = await PATCH(req(), ctx());
    expect(res.status).toBe(403);
    expect(m.setQuotationMarkup).not.toHaveBeenCalled();
  });
  it.each([['cce'], ['manager'], ['super_admin']])('%s → 200', async (role) => {
    as([role]);
    const res = await PATCH(req(), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: PRICING });
    expect(m.setQuotationMarkup).toHaveBeenCalledWith(expect.objectContaining({ userId: 9 }), 5, LINES);
  });
  it('401 without a session', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    m.getPermissionMap.mockResolvedValue(new Map());
    expect((await PATCH(req(), ctx())).status).toBe(401);
  });
});

describe('PATCH markup — auth (v2 permission mode)', () => {
  it('cce with workshop view but without the grant → 403 (sensitive action)', async () => {
    as(['cce'], new Map([[V2_MARKER, true], [VIEW, true]]));
    expect((await PATCH(req(), ctx())).status).toBe(403);
  });
  it('cce with the grant → 200', async () => {
    as(['cce'], new Map([[V2_MARKER, true], [GRANT, true]]));
    expect((await PATCH(req(), ctx())).status).toBe(200);
  });
});

describe('PATCH markup — request guards', () => {
  beforeEach(() => as(['cce']));

  it('cross-origin → 403 before auth', async () => {
    const res = await PATCH(req({ lines: LINES }, { origin: 'https://evil.example' }), ctx());
    expect(res.status).toBe(403);
    expect(m.getUserFromRequest).not.toHaveBeenCalled();
  });
  it('missing Origin → 403', async () => {
    const r = new NextRequest('http://localhost/api/workshop/quotations/5/markup', {
      method: 'PATCH', headers: { 'content-type': 'application/json', host: 'localhost' }, body: JSON.stringify({ lines: LINES }),
    });
    expect((await PATCH(r, ctx())).status).toBe(403);
  });
  it('non-JSON content type → 415', async () => {
    expect((await PATCH(req({ lines: LINES }, { 'content-type': 'text/plain' }), ctx())).status).toBe(415);
  });
  it.each(['abc', '0', '-1', '1.5', '9999999999'])('bad qid %s → 400', async (qid) => {
    expect((await PATCH(req(), ctx(qid))).status).toBe(400);
  });
  it.each([
    ['factor 1.4', { lines: [{ itemId: 11, factor: 1.4 }] }],
    ['factor as string', { lines: [{ itemId: 11, factor: '1.3' }] }],
    ['empty lines', { lines: [] }],
    ['duplicate itemIds', { lines: [{ itemId: 11, factor: 1.3 }, { itemId: 11, factor: 1.5 }] }],
    ['51 lines', { lines: Array.from({ length: 51 }, (_, i) => ({ itemId: i + 1, factor: 1.3 })) }],
    ['non-integer itemId', { lines: [{ itemId: 1.5, factor: 1.3 }] }],
    ['client-supplied price', { lines: [{ itemId: 11, factor: 1.3, customerUnitPrice: 1 }] }],
  ])('%s → 400', async (_label, body) => {
    const res = await PATCH(req(body), ctx());
    expect(res.status).toBe(400);
    expect(m.setQuotationMarkup).not.toHaveBeenCalled();
  });
  it('malformed JSON → 400', async () => {
    expect((await PATCH(req('{not json'), ctx())).status).toBe(400);
  });
  it('50 lines accepted', async () => {
    const lines = Array.from({ length: 50 }, (_, i) => ({ itemId: i + 1, factor: 1.3 }));
    expect((await PATCH(req({ lines }), ctx())).status).toBe(200);
  });
  it('503 until the schema exists', async () => {
    m.schema.mockResolvedValue(false);
    expect((await PATCH(req(), ctx())).status).toBe(503);
  });
  it.each([
    [409, MARKUP_MSG.notVendor],
    [409, MARKUP_MSG.status],
    [400, MARKUP_MSG.foreignItem],
    [404, MARKUP_MSG.notFound],
  ])('service %i is passed through', async (status, message) => {
    m.setQuotationMarkup.mockRejectedValue(new MarkupError(message, status));
    const res = await PATCH(req(), ctx());
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ success: false, error: message });
  });
  it('unexpected error → 500 with a generic message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.setQuotationMarkup.mockRejectedValue(new Error('db down: secret'));
    const res = await PATCH(req(), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to set markup' });
    spy.mockRestore();
  });
});
