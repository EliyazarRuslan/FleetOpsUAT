import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  probe: vi.fn(),
  retry: vi.fn(),
  audit: vi.fn(async () => {}),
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
vi.mock('@/server/maximo/store', () => ({ requestRetry: m.retry }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { POST } from './route';

const URL = 'http://localhost/api/settings/maximo-sync/retry';
const post = (body: unknown, origin = 'http://localhost') =>
  new NextRequest(URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, host: 'localhost' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const as = (role: string) => m.user.mockResolvedValue({ userId: 7, email: 'a@gb.com', role, roles: [role], branchId: null });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('MAXIMO_SYNC_MODE', 'live');
  m.getReadPool.mockResolvedValue({ request: vi.fn() });
  m.probe.mockResolvedValue(true);
  m.retry.mockResolvedValue(true);
  m.audit.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/settings/maximo-sync/retry', () => {
  it.each([[''], ['off']])('mode %j → 404 with no auth and no pool', async (v) => {
    vi.stubEnv('MAXIMO_SYNC_MODE', v);
    as('super_admin');
    expect((await POST(post({ workshopJobId: 'J1' }))).status).toBe(404);
    expect(m.user).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.retry).not.toHaveBeenCalled();
  });
  it('cross-origin → 403, nothing run', async () => {
    as('super_admin');
    expect((await POST(post({ workshopJobId: 'J1' }, 'https://evil.example'))).status).toBe(403);
    expect(m.retry).not.toHaveBeenCalled();
  });
  it('401 without a session', async () => {
    m.user.mockResolvedValue(null);
    expect((await POST(post({ workshopJobId: 'J1' }))).status).toBe(401);
  });
  it('403 for cce', async () => {
    as('cce');
    expect((await POST(post({ workshopJobId: 'J1' }))).status).toBe(403);
    expect(m.retry).not.toHaveBeenCalled();
  });
  it('404 when the schema probe is false', async () => {
    as('super_admin');
    m.probe.mockResolvedValue(false);
    expect((await POST(post({ workshopJobId: 'J1' }))).status).toBe(404);
    expect(m.retry).not.toHaveBeenCalled();
  });
  it.each([
    [{ workshopJobId: '' }], [{ workshopJobId: '   ' }], [{ workshopJobId: 'x'.repeat(101) }],
    [{}], [{ workshopJobId: 'J1', extra: 1 }], [{ workshopJobId: 5 }], ['not json{'],
  ])('bad body %j → 400', async (body) => {
    as('super_admin');
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(m.retry).not.toHaveBeenCalled();
  });
  it('404 for an unknown job, no audit', async () => {
    as('super_admin');
    m.retry.mockResolvedValue(false);
    expect((await POST(post({ workshopJobId: 'NOPE' }))).status).toBe(404);
    expect(m.audit).not.toHaveBeenCalled();
  });
  it('200 requeues with the actor id (trimmed id) and audits', async () => {
    as('super_admin');
    const res = await POST(post({ workshopJobId: ' J1 ' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(m.retry).toHaveBeenCalledWith('J1', 7);
    expect(m.audit).toHaveBeenCalledTimes(1);
    const entry = (m.audit.mock.calls[0] as unknown[])[1] as Record<string, string>;
    expect(entry.recordId).toBe('J1');
    expect(entry.summary).toContain('maximo_sync.retry');
  });
  it('an audit failure does not fail the request', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.audit.mockRejectedValue(new Error('audit down'));
    expect((await POST(post({ workshopJobId: 'J1' }))).status).toBe(200);
    await Promise.resolve();
    spy.mockRestore();
  });
  it('a thrown store error → 503 without its text', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('super_admin');
    m.retry.mockRejectedValue(new Error('secret sql detail'));
    const res = await POST(post({ workshopJobId: 'J1' }));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
    expect(spy.mock.calls[0][0]).toContain('[maximo]');
    spy.mockRestore();
  });
});
