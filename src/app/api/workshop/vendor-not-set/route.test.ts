import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), getPermissionMap: vi.fn(), list: vi.fn(), schema: vi.fn() }));

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: m.getUserFromRequest,
}));
vi.mock('@/server/fieldPermissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/fieldPermissions')>()),
  getPermissionMap: m.getPermissionMap,
}));
vi.mock('@/server/vendorPortal/vendorNotSet', () => ({ listVendorNotSet: m.list }));
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: m.schema }));

import { GET } from './route';

const ROWS = [{ workshopJobId: 'wj1', vehicleNumber: 'SGP1A', workshopName: 'abc', checkedInAt: null }];
const req = () => new NextRequest('http://localhost/api/workshop/vendor-not-set');
function as(roles: string[], perms = new Map<string, boolean>()) {
  m.getUserFromRequest.mockResolvedValue({ userId: 9, email: 'x@gb.com', role: roles[0], roles, branchId: null });
  m.getPermissionMap.mockResolvedValue(perms);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.list.mockResolvedValue(ROWS);
  m.schema.mockResolvedValue(true);
});

describe('GET /api/workshop/vendor-not-set', () => {
  it.each([['cce'], ['manager'], ['workshop_staff'], ['super_admin']])('%s → 200 no-store', async (role) => {
    as([role]);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: ROWS });
  });
  it.each([['ccr'], ['traffic_controller']])('%s → 403', async (role) => {
    as([role]);
    expect((await GET(req())).status).toBe(403);
    expect(m.list).not.toHaveBeenCalled();
  });
  it('v2 without workshop view → 403', async () => {
    as(['cce'], new Map([['__system__::__policy__::v2', true]]));
    expect((await GET(req())).status).toBe(403);
  });
  it('500 generic', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as(['cce']);
    m.list.mockRejectedValue(new Error('db'));
    expect((await GET(req())).status).toBe(500);
    spy.mockRestore();
  });
  it('[] while the vendor-portal schema is missing', async () => {
    as(['cce']);
    m.schema.mockResolvedValue(false);
    const res = await GET(req());
    expect(await res.json()).toEqual({ success: true, data: [] });
    expect(m.list).not.toHaveBeenCalled();
  });
});
