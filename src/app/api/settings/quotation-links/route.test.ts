import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ user: vi.fn(), get: vi.fn(), set: vi.fn(), audit: vi.fn(async () => {}) }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    // Same union check as the real requireRole, over the stubbed session.
    requireRole: async (_req: unknown, allowed: string[]) => {
      const u = await m.user();
      if (!u) throw new actual.AuthError('Not authenticated', 401);
      if (!u.roles.some((r: string) => allowed.includes(r))) throw new actual.AuthError('Insufficient permissions', 403);
      return u;
    },
  };
});
vi.mock('@/server/appSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/appSettings')>()),
  getBooleanSetting: m.get,
  setBooleanSetting: m.set,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { GET, PATCH } from './route';
import { AppSettingsUnavailable } from '@/server/appSettings';

const URL = 'http://localhost/api/settings/quotation-links';
const patch = (body: unknown, origin = 'http://localhost') =>
  new NextRequest(URL, { method: 'PATCH', headers: { 'content-type': 'application/json', origin, host: 'localhost' }, body: JSON.stringify(body) });
const as = (role: string) => m.user.mockResolvedValue({ userId: 1, email: 'a@gb.com', role, roles: [role], branchId: null });

beforeEach(() => {
  vi.clearAllMocks();
  m.get.mockResolvedValue(true);
  m.set.mockResolvedValue(undefined);
});

describe('settings/quotation-links', () => {
  it('GET returns the switch (super_admin, no-store)', async () => {
    as('super_admin');
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { legacyLinkEnabled: true } });
  });
  it.each([['cce'], ['manager']])('%s → 403 on GET and PATCH', async (role) => {
    as(role);
    expect((await GET(new NextRequest(URL))).status).toBe(403);
    expect((await PATCH(patch({ legacyLinkEnabled: false }))).status).toBe(403);
    expect(m.set).not.toHaveBeenCalled();
  });
  it('PATCH switches it off and audits old → new', async () => {
    as('super_admin');
    const res = await PATCH(patch({ legacyLinkEnabled: false }));
    expect(res.status).toBe(200);
    expect(m.set).toHaveBeenCalledWith('quotation.legacy_link_enabled', false, 1);
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ oldValue: 'true', newValue: 'false' }));
  });
  it.each([[{ legacyLinkEnabled: 'no' }], [{}], [{ legacyLinkEnabled: true, extra: 1 }]])('bad body %j → 400', async (body) => {
    as('super_admin');
    expect((await PATCH(patch(body))).status).toBe(400);
  });
  it('cross-origin PATCH → 403', async () => {
    as('super_admin');
    expect((await PATCH(patch({ legacyLinkEnabled: false }, 'https://evil.example'))).status).toBe(403);
  });
  it('503 while the table is missing', async () => {
    as('super_admin');
    m.set.mockRejectedValue(new AppSettingsUnavailable());
    expect((await PATCH(patch({ legacyLinkEnabled: false }))).status).toBe(503);
  });
  it('DB failure → 503 with a clear message (GET and PATCH)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.get.mockRejectedValue(new Error('db down'));
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ success: false, error: 'Settings are unavailable right now — try again shortly' });
    m.get.mockResolvedValue(true);
    m.set.mockRejectedValue(new Error('db down'));
    expect((await PATCH(patch({ legacyLinkEnabled: false }))).status).toBe(503);
    spy.mockRestore();
  });
});
