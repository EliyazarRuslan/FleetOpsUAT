// guardVendorAdmin against the REAL permission engine (accessControl +
// fieldPermissions verdict logic); only the permission rows and the session are stubbed.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getPermissionMap: vi.fn(),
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
vi.mock('@/server/vendorPortal/schema', () => ({ hasVendorPortalSchema: vi.fn(async () => true) }));
vi.mock('@/server/vendorPortal/adminUsers', () => ({
  findActiveWorkshopVendor: vi.fn(async () => ({ id: 'vnd_1', name: 'Ace Motors' })),
}));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn() }));

import { guardVendorAdmin } from './shared';

const V2_MARKER = '__system__::__policy__::v2';
const GRANT = 'admin_team::settings::__action__:vendors:manage-users';

function req() {
  return new NextRequest('http://localhost/api/settings/vendors/vnd_1/users/vu_1', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost' },
    body: JSON.stringify({ action: 'reset' }),
  });
}

async function statusFor(roles: string[], perms: Map<string, boolean>): Promise<number> {
  m.getUserFromRequest.mockResolvedValue({ userId: 9, email: 'x@gb.com', role: roles[0], roles, branchId: null });
  m.getPermissionMap.mockResolvedValue(perms);
  try {
    const ctx = await guardVendorAdmin(req(), 'vnd_1');
    return ctx instanceof NextResponse ? ctx.status : 200;
  } catch (e) {
    return (e as { status?: number }).status ?? 500;
  }
}

beforeEach(() => vi.clearAllMocks());

describe('guardVendorAdmin — legacy (non-v2) permission mode', () => {
  const legacy = new Map<string, boolean>();
  it.each([['ccr'], ['srt'], ['manager'], ['cce']])('%s → 403', async (role) => {
    expect(await statusFor([role], legacy)).toBe(403);
  });
  it('admin_team → allowed', async () => {
    expect(await statusFor(['admin_team'], legacy)).toBe(200);
  });
  it('super_admin → allowed', async () => {
    expect(await statusFor(['super_admin'], legacy)).toBe(200);
  });
});

describe('guardVendorAdmin — v2 permission mode', () => {
  it('admin_team without the grant → 403 (sensitive action)', async () => {
    expect(await statusFor(['admin_team'], new Map([[V2_MARKER, true]]))).toBe(403);
  });
  it('admin_team with the grant → allowed', async () => {
    expect(await statusFor(['admin_team'], new Map([[V2_MARKER, true], [GRANT, true]]))).toBe(200);
  });
});
