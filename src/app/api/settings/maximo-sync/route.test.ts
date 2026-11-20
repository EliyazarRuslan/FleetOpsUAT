import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  probe: vi.fn(),
  load: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, getPool: m.getPool, sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    requireRole: async (_req: unknown, allowed: string[]) => {
      const u = await m.user();
      if (!u) throw new actual.AuthError('Not authenticated', 401);
      if (!u.roles.some((r: string) => allowed.includes(r))) throw new actual.AuthError('Insufficient permissions', 403);
      return u;
    },
  };
});
vi.mock('@/server/maximo/schema', () => ({ hasMaximoSyncSchema: m.probe }));
vi.mock('@/server/maximo/summary', () => ({ loadMaximoSyncSummary: m.load }));

import { GET } from './route';

const URL = 'http://localhost/api/settings/maximo-sync';
const as = (role: string) => m.user.mockResolvedValue({ userId: 7, email: 'a@gb.com', role, roles: [role], branchId: null });
const DATA = { mode: 'mock', counts: { PENDING: 0, SYNCED: 1, HELD: 0, FAILED: 0 } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('MAXIMO_SYNC_MODE', 'mock');
  m.getReadPool.mockResolvedValue({ request: vi.fn() });
  m.probe.mockResolvedValue(true);
  m.load.mockResolvedValue(DATA);
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/settings/maximo-sync', () => {
  it('401 without a session', async () => {
    m.user.mockResolvedValue(null);
    expect((await GET(new NextRequest(URL))).status).toBe(401);
  });
  it('403 for cce', async () => {
    as('cce');
    expect((await GET(new NextRequest(URL))).status).toBe(403);
    expect(m.load).not.toHaveBeenCalled();
  });
  it.each([[''], ['off'], ['bogus']])('mode %j → 404 before auth and before any pool', async (v) => {
    vi.stubEnv('MAXIMO_SYNC_MODE', v);
    as('super_admin');
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Not found' });
    expect(m.user).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
  });
  it('404 when the schema probe is false', async () => {
    as('super_admin');
    m.probe.mockResolvedValue(false);
    expect((await GET(new NextRequest(URL))).status).toBe(404);
    expect(m.load).not.toHaveBeenCalled();
  });
  it('200 with the summary and no-store', async () => {
    as('super_admin');
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: DATA });
    expect(m.getPool).not.toHaveBeenCalled();
  });
  it('a thrown error → 503 without its text', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.load.mockRejectedValue(new Error('secret db detail'));
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
    expect(spy.mock.calls[0][0]).toContain('[maximo]');
    spy.mockRestore();
  });
});
