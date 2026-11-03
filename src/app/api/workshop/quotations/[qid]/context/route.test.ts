// GET context against the REAL permission engine; only permission rows, the
// session and the service are stubbed.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getPermissionMap: vi.fn(),
  getApproverContext: vi.fn(),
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
vi.mock('@/server/vendorPortal/approverContext', () => ({ getApproverContext: m.getApproverContext }));

import { GET } from './route';

const V2_MARKER = '__system__::__policy__::v2';
const DATA = { quotation: { id: 5 } };

const req = () => new NextRequest('http://localhost/api/workshop/quotations/5/context');
const ctx = (qid = '5') => ({ params: Promise.resolve({ qid }) });

function as(roles: string[], perms = new Map<string, boolean>()) {
  m.getUserFromRequest.mockResolvedValue({ userId: 9, email: 'x@gb.com', role: roles[0], roles, branchId: null });
  m.getPermissionMap.mockResolvedValue(perms);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.schema.mockResolvedValue(true);
  m.getApproverContext.mockResolvedValue(DATA);
});

describe('GET context — legacy permission mode', () => {
  it.each([['ccr'], ['srt'], ['traffic_controller'], ['finance'], ['recovery_team']])('%s → 403', async (role) => {
    as([role]);
    expect((await GET(req(), ctx())).status).toBe(403);
    expect(m.getApproverContext).not.toHaveBeenCalled();
  });
  it.each([['cce'], ['manager'], ['super_admin']])('%s → 200 with customer pricing', async (role) => {
    as([role]);
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: DATA });
    expect(m.getApproverContext).toHaveBeenCalledWith(5, { canSetMarkup: true });
  });
  it.each([['customer_service'], ['branch_manager'], ['workshop_staff']])('%s → 200 without customer pricing', async (role) => {
    as([role]);
    expect((await GET(req(), ctx())).status).toBe(200);
    expect(m.getApproverContext).toHaveBeenCalledWith(5, { canSetMarkup: false });
  });
  it('401 without a session', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    m.getPermissionMap.mockResolvedValue(new Map());
    expect((await GET(req(), ctx())).status).toBe(401);
  });
});

describe('GET context — v2 permission mode', () => {
  it('cce without workshop view → 403', async () => {
    as(['cce'], new Map([[V2_MARKER, true]]));
    expect((await GET(req(), ctx())).status).toBe(403);
  });
  it('v2: view without the markup grant → no customer pricing; with it → pricing', async () => {
    as(['cce'], new Map([[V2_MARKER, true], ['cce::workshop::__module__', true]]));
    await GET(req(), ctx());
    expect(m.getApproverContext).toHaveBeenLastCalledWith(5, { canSetMarkup: false });
    as(['cce'], new Map([[V2_MARKER, true], ['cce::workshop::__module__', true], ['cce::workshop::__action__:quotation:set-markup', true]]));
    await GET(req(), ctx());
    expect(m.getApproverContext).toHaveBeenLastCalledWith(5, { canSetMarkup: true });
  });
  it('ccr granted workshop view → 200 (admin decides in v2)', async () => {
    as(['ccr'], new Map([[V2_MARKER, true], ['ccr::workshop::__module__', true]]));
    expect((await GET(req(), ctx())).status).toBe(200);
  });
});

describe('GET context — responses', () => {
  beforeEach(() => as(['cce']));
  it.each(['x', '0', '12345678901'])('bad qid %s → 400', async (qid) => {
    expect((await GET(req(), ctx(qid))).status).toBe(400);
  });
  it('404 when missing', async () => {
    m.getApproverContext.mockResolvedValue(null);
    expect((await GET(req(), ctx())).status).toBe(404);
  });
  it('503 until the schema exists', async () => {
    m.schema.mockResolvedValue(false);
    expect((await GET(req(), ctx())).status).toBe(503);
  });
  it('500 with a generic message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getApproverContext.mockRejectedValue(new Error('boom'));
    const res = await GET(req(), ctx());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to load quotation context' });
    spy.mockRestore();
  });
});
