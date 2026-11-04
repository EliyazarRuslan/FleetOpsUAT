import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(), pool: vi.fn(),
  list: vi.fn(), detail: vi.fn(), ensure: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: m.pool, sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
// Legacy-mode policy: the call site's legacyRoles decide (super_admin is always in them).
vi.mock('@/server/accessControl', async () => {
  const { AuthError } = await import('@/lib/auth');
  type Opts = { legacyRoles?: readonly string[] };
  const allowed = (user: { roles: string[] }, opts: Opts) => user.roles.some((r) => opts.legacyRoles?.includes(r));
  return {
    canViewModuleFor: async (user: { roles: string[] }, _module: string, opts: Opts) => allowed(user, opts),
    requirePrincipalAction: async (user: { roles: string[] }, _module: string, _action: string, opts: Opts) => {
      if (!allowed(user, opts)) throw new AuthError('Insufficient permissions', 403);
      return user;
    },
  };
});
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/preopen/list', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/preopen/list')>()),
  listChecks: m.list,
}));
vi.mock('@/server/preopen/detail', () => ({ getCheckDetail: m.detail }));
vi.mock('@/server/preopen/create', () => ({ ensurePreopenCheck: m.ensure }));

import { PreopenError } from '@/server/preopen/errors';
import { GET as LIST, POST as CREATE } from './route';
import { GET as DETAIL } from './[id]/route';

const BASE = 'http://localhost/api/pre-open';
const ID = '33333333-3333-4333-8333-333333333333';
const READ_POOL = { tag: 'read' };
const WRITE_POOL = { tag: 'write' };
const as = (role: string) => m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, role, roles: [role], branchId: null });
const params = (id = ID) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown, headers: Record<string, string> = {}) => new NextRequest(BASE, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
  body: JSON.stringify(body),
});
const list = (qs = 'tab=qc&page=2') => LIST(new NextRequest(`${BASE}?${qs}`));

type Call = () => Promise<Response>;
const ROUTES: Record<string, Call> = {
  list: () => list(),
  detail: () => DETAIL(new NextRequest(`${BASE}/${ID}`), params()),
  create: () => CREATE(post({ voucherId: 42 })),
};

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue(READ_POOL);
  m.pool.mockResolvedValue(WRITE_POOL);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.list.mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25, counts: { prep: 0, qc: 0 }, unlogged: [] });
  m.detail.mockResolvedValue({ id: ID });
  m.ensure.mockResolvedValue({ created: true, checkId: ID, ref: 'POC-2026-00001' });
});

describe('permission matrix', () => {
  // [route, cce, admin_team, traffic_controller, manager, qc_lead, ccr, super_admin]
  const MATRIX: [string, ...number[]][] = [
    ['list', 200, 200, 200, 200, 200, 403, 200],
    ['detail', 200, 200, 200, 200, 200, 403, 200],
    ['create', 201, 201, 403, 403, 403, 403, 201],
  ];
  const ROLES = ['cce', 'admin_team', 'traffic_controller', 'manager', 'qc_lead', 'ccr', 'super_admin'];
  it.each(MATRIX)('%s', async (route, ...expected) => {
    for (const [i, role] of ROLES.entries()) {
      as(role);
      expect([role, (await ROUTES[route]()).status]).toEqual([role, expected[i]]);
    }
  });

  it('unauthenticated → 401 everywhere', async () => {
    m.user.mockResolvedValue(null);
    for (const call of Object.values(ROUTES)) expect((await call()).status).toBe(401);
  });
});

describe('flag and schema gate', () => {
  it('flag off → 404 everywhere, no pool and no service touched', async () => {
    as('super_admin');
    m.flag.mockReturnValue(false);
    for (const call of Object.values(ROUTES)) {
      const res = await call();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ success: false, error: 'Not found' });
    }
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    expect(m.schema).not.toHaveBeenCalled();
    expect(m.list).not.toHaveBeenCalled();
    expect(m.detail).not.toHaveBeenCalled();
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('schema missing → 404 everywhere', async () => {
    as('cce');
    m.schema.mockResolvedValue(false);
    for (const call of Object.values(ROUTES)) expect((await call()).status).toBe(404);
    expect(m.ensure).not.toHaveBeenCalled();
  });
});

describe('GET /api/pre-open (list)', () => {
  it('parses the query and reads on the read pool, no-store envelope', async () => {
    as('cce');
    const res = await list('tab=all&status=QC_FAILED&q=SKA1234&page=3');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ success: true, data: { rows: [], unlogged: [] } });
    expect(m.list).toHaveBeenCalledWith(READ_POOL, { tab: 'all', status: 'QC_FAILED', q: 'SKA1234', page: 3 });
  });

  it('defaults: tab prep, page 1', async () => {
    as('cce');
    expect((await list('')).status).toBe(200);
    expect(m.list).toHaveBeenCalledWith(READ_POOL, { tab: 'prep', page: 1 });
  });

  it.each([
    ['tab=bogus'],
    ['page=0'],
    ['page=-1'],
    ['page=1.5'],
    ['page=abc'],
    [`q=${'x'.repeat(51)}`],
    ['tab=all&status=NOPE'],
    ['extra=1'],
  ])('bad query %s → 400 INVALID, no read', async (qs) => {
    as('cce');
    const res = await list(qs);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID');
    expect(m.list).not.toHaveBeenCalled();
  });

  it('q of exactly 50 characters is accepted', async () => {
    as('cce');
    expect((await list(`q=${'x'.repeat(50)}`)).status).toBe(200);
  });
});

describe('GET /api/pre-open/[id] (detail)', () => {
  it('reads on the write pool (fresh rowVersion)', async () => {
    as('qc_lead');
    const res = await ROUTES.detail();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { id: ID } });
    expect(m.detail).toHaveBeenCalledWith(WRITE_POOL, ID);
  });

  it('a non-uuid id → 404 before any read', async () => {
    as('cce');
    expect((await DETAIL(new NextRequest(`${BASE}/x`), params('x'))).status).toBe(404);
    expect(m.detail).not.toHaveBeenCalled();
  });

  it('NOT_FOUND from the read model → 404 with the code', async () => {
    as('cce');
    m.detail.mockRejectedValue(new PreopenError('NOT_FOUND', 'Pre-open check not found'));
    const res = await ROUTES.detail();
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, code: 'NOT_FOUND' });
  });

  it('unexpected errors → 500 without echoing internals', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('cce');
    m.detail.mockRejectedValue(new Error('Login failed for user sa at 10.0.0.5'));
    const res = await ROUTES.detail();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('10.0.0.5');
    err.mockRestore();
  });
});

describe('POST /api/pre-open (create from voucher)', () => {
  it('created → 201 with the check id and ref', async () => {
    as('cce');
    const res = await ROUTES.create();
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: { created: true, checkId: ID, ref: 'POC-2026-00001' } });
    expect(m.ensure).toHaveBeenCalledWith(42);
  });

  it('already exists → 200 with the existing check id', async () => {
    as('cce');
    m.ensure.mockResolvedValue({ created: false, reason: 'EXISTS', checkId: ID });
    const res = await ROUTES.create();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { created: false, checkId: ID } });
  });

  it('not a signed pre-open voucher → 400 NOT_APPLICABLE', async () => {
    as('cce');
    m.ensure.mockResolvedValue({ created: false, reason: 'NOT_APPLICABLE' });
    const res = await ROUTES.create();
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ success: false, code: 'NOT_APPLICABLE' });
  });

  it.each([['OFF'], ['NO_SCHEMA']])('%s after the gate (flag flipped mid-request) → 404', async (reason) => {
    as('cce');
    m.ensure.mockResolvedValue({ created: false, reason });
    expect((await ROUTES.create()).status).toBe(404);
  });

  it.each([
    [{ voucherId: 0 }],
    [{ voucherId: -3 }],
    [{ voucherId: 1.5 }],
    [{ voucherId: '42' }],
    [{}],
    [{ voucherId: 42, extra: true }],
    [null],
  ])('bad body %j → 400 INVALID, nothing created', async (body) => {
    as('cce');
    const res = await CREATE(post(body));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID');
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('cross-origin → 403 and non-JSON → 415, before auth', async () => {
    as('cce');
    expect((await CREATE(post({ voucherId: 42 }, { origin: 'https://evil.example' }))).status).toBe(403);
    expect((await CREATE(post({ voucherId: 42 }, { 'content-type': 'text/plain' }))).status).toBe(415);
    expect(m.user).not.toHaveBeenCalled();
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('rate limited → 429 with Retry-After, nothing created', async () => {
    as('cce');
    m.limit.mockResolvedValue({ allowed: false, resetIn: 4_200 });
    const res = await ROUTES.create();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('5');
    expect(m.limit).toHaveBeenCalledWith('preopen-write:5', expect.objectContaining({ max: 60 }));
    expect(m.ensure).not.toHaveBeenCalled();
  });

  it('a store failure (counter exhausted) maps through the shared error mapping', async () => {
    as('cce');
    m.ensure.mockRejectedValue(new PreopenError('SEQUENCE_EXHAUSTED', 'No more refs this year'));
    const res = await ROUTES.create();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SEQUENCE_EXHAUSTED' });
  });
});
