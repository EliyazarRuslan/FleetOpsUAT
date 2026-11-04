import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(), pool: vi.fn(),
  add: vi.fn(), move: vi.fn(), verify: vi.fn(), reopen: vi.fn(),
  /** Extra catalog grants on top of the legacy defaults, as `role:action`. */
  grants: new Set<string>(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: m.pool, sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
// Legacy-mode policy: the call site's legacyRoles decide (super_admin is always
// in them); `m.grants` simulates an Access Control grant beyond the defaults.
vi.mock('@/server/accessControl', async () => {
  const { AuthError } = await import('@/lib/auth');
  type Opts = { legacyRoles?: readonly string[] };
  type User = { roles: string[] };
  const legacy = (user: User, opts: Opts) => user.roles.some((r) => opts.legacyRoles?.includes(r));
  return {
    canViewModuleFor: async (user: User, _module: string, opts: Opts) => legacy(user, opts),
    requirePrincipalAction: async (user: User, _module: string, action: string, opts: Opts) => {
      if (!legacy(user, opts) && !user.roles.some((r) => m.grants.has(`${r}:${action}`))) {
        throw new AuthError('Insufficient permissions', 403);
      }
      return user;
    },
  };
});
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/preopen/actions', () => ({
  addManualAction: m.add, moveAction: m.move, verifyAction: m.verify, reopenAction: m.reopen,
}));

import { conflict, PreopenError } from '@/server/preopen/errors';
import { POST as ADD } from './[id]/actions/route';
import { PATCH } from './[id]/actions/[actionId]/route';

const BASE = 'http://localhost/api/pre-open';
const ID = '33333333-3333-4333-8333-333333333333';
const AID = '44444444-4444-4444-8444-444444444444';
const RV = '0x00000000000007D1';
const WRITE_POOL = { tag: 'write' };
const VIEW = { id: ID, rowVersion: '0x00000000000007D2', actions: [{ id: AID }] };
const SELF_VERIFY_MESSAGE = 'Another QC Lead must verify an action you completed';

const as = (role: string) =>
  m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, fullName: `The ${role}`, role, roles: [role], branchId: null });
const actor = (role: string) => ({ userId: 5, email: `${role}@gb.com`, fullName: `The ${role}` });

const request = (url: string, method: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(url, {
  method,
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
  body: JSON.stringify(body),
});
const add = (body: unknown = { rowVersion: RV, category: 'BODYWORK', label: 'Polish bonnet' }, id = ID, headers = {}) =>
  ADD(request(`${BASE}/${id}/actions`, 'POST', body, headers), { params: Promise.resolve({ id }) });
const patch = (body: unknown, ids: { id?: string; actionId?: string } = {}, headers = {}) => {
  const id = ids.id ?? ID;
  const actionId = ids.actionId ?? AID;
  return PATCH(request(`${BASE}/${id}/actions/${actionId}`, 'PATCH', body, headers), { params: Promise.resolve({ id, actionId }) });
};

const BODIES = {
  start: { op: 'start', rowVersion: RV },
  done: { op: 'done', rowVersion: RV, note: 'Polished and waxed' },
  'reopen-own': { op: 'reopen-own', rowVersion: RV },
  waive: { op: 'waive', rowVersion: RV, note: 'Cosmetic only, customer accepted' },
  verify: { op: 'verify', rowVersion: RV },
  'qc-reopen': { op: 'qc-reopen', rowVersion: RV, note: 'Swirl marks still visible' },
} as const;
type Op = keyof typeof BODIES;

const SERVICES = () => [m.add, m.move, m.verify, m.reopen];

beforeEach(() => {
  vi.clearAllMocks();
  m.grants.clear();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
  m.pool.mockResolvedValue(WRITE_POOL);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  for (const service of SERVICES()) service.mockResolvedValue(VIEW);
});

describe('permission per op', () => {
  // [route, cce, admin_team, traffic_controller, manager, qc_lead, ccr, super_admin]
  const ROLES = ['cce', 'admin_team', 'traffic_controller', 'manager', 'qc_lead', 'ccr', 'super_admin'];
  const MATRIX: [string, ...number[]][] = [
    ['add', 201, 201, 403, 403, 403, 403, 201],
    ['start', 200, 200, 403, 403, 403, 403, 200],
    ['done', 200, 200, 403, 403, 403, 403, 200],
    ['reopen-own', 200, 200, 403, 403, 403, 403, 200],
    ['waive', 200, 403, 403, 200, 403, 403, 200],
    ['verify', 403, 403, 403, 403, 200, 403, 200],
    ['qc-reopen', 403, 403, 403, 403, 200, 403, 200],
  ];
  const call = (route: string) => (route === 'add' ? add() : patch(BODIES[route as Op]));

  it.each(MATRIX)('%s', async (route, ...expected) => {
    for (const [i, role] of ROLES.entries()) {
      as(role);
      expect([role, (await call(route)).status]).toEqual([role, expected[i]]);
    }
  });

  it('a cce cannot verify: 403 before any service call', async () => {
    as('cce');
    const res = await patch(BODIES.verify);
    expect(res.status).toBe(403);
    expect(m.verify).not.toHaveBeenCalled();
  });

  it('a qc_lead cannot waive by default, but can once granted preopen:waive-action', async () => {
    as('qc_lead');
    expect((await patch(BODIES.waive)).status).toBe(403);
    expect(m.move).not.toHaveBeenCalled();
    m.grants.add('qc_lead:preopen:waive-action');
    expect((await patch(BODIES.waive)).status).toBe(200);
    expect(m.move).toHaveBeenCalledWith(WRITE_POOL, ID, AID, { rowVersion: RV, to: 'WAIVED', note: BODIES.waive.note }, actor('qc_lead'), { canWaive: true });
  });

  it('a qc_lead granted only qc-sign cannot use the prep ops (start)', async () => {
    as('qc_lead');
    expect((await patch(BODIES.start)).status).toBe(403);
    expect(m.move).not.toHaveBeenCalled();
  });

  it('unauthenticated → 401', async () => {
    m.user.mockResolvedValue(null);
    expect((await add()).status).toBe(401);
    expect((await patch(BODIES.start)).status).toBe(401);
  });
});

describe('op → service', () => {
  it.each([
    ['start', 'move', [{ rowVersion: RV, to: 'IN_PROGRESS' }, { canWaive: false }]],
    ['done', 'move', [{ rowVersion: RV, to: 'DONE', note: BODIES.done.note }, { canWaive: false }]],
    ['reopen-own', 'move', [{ rowVersion: RV, to: 'OPEN' }, { canWaive: false }]],
    ['waive', 'move', [{ rowVersion: RV, to: 'WAIVED', note: BODIES.waive.note }, { canWaive: true }]],
    ['verify', 'verify', [{ rowVersion: RV }]],
    ['qc-reopen', 'reopen', [{ rowVersion: RV, note: BODIES['qc-reopen'].note }]],
  ] as const)('%s → %s on the write pool, fresh detail view back', async (op, service, [input, opts]) => {
    as('super_admin');
    const res = await patch(BODIES[op]);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: VIEW });
    const args = [WRITE_POOL, ID, AID, input, actor('super_admin'), ...(opts ? [opts] : [])];
    expect(m[service]).toHaveBeenCalledWith(...args);
    for (const other of SERVICES().filter((s) => s !== m[service])) expect(other).not.toHaveBeenCalled();
  });

  it('add → addManualAction on the write pool, 201 with the fresh detail view', async () => {
    as('cce');
    const res = await add();
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: VIEW });
    expect(m.add).toHaveBeenCalledWith(WRITE_POOL, ID, { rowVersion: RV, category: 'BODYWORK', label: 'Polish bonnet' }, actor('cce'));
  });
});

describe('errors', () => {
  it('stale rowVersion → 409 CONFLICT (add and every op)', async () => {
    as('super_admin');
    for (const service of SERVICES()) service.mockRejectedValue(conflict());
    const all = [await add(), ...(await Promise.all(Object.values(BODIES).map((b) => patch(b))))];
    for (const res of all) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ success: false, code: 'CONFLICT' });
    }
  });

  it('self-verification → 409 SELF_VERIFY with the owner message, super_admin included', async () => {
    as('super_admin');
    m.verify.mockRejectedValue(new PreopenError('SELF_VERIFY', SELF_VERIFY_MESSAGE));
    const res = await patch(BODIES.verify);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ success: false, error: SELF_VERIFY_MESSAGE, code: 'SELF_VERIFY' });
  });

  it('an illegal move → 409 BAD_STATUS', async () => {
    as('cce');
    m.move.mockRejectedValue(new PreopenError('BAD_STATUS', 'An action cannot move from DONE to IN_PROGRESS'));
    const res = await patch(BODIES.start);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'BAD_STATUS' });
  });

  it('unexpected errors → 500 without echoing internals', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('cce');
    m.move.mockRejectedValue(new Error('Deadlock on fc_preopen_actions at 10.0.0.5'));
    const res = await patch(BODIES.done);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('10.0.0.5');
    err.mockRestore();
  });
});

describe('validation', () => {
  it.each([
    [{ op: 'nope', rowVersion: RV }],
    [{ op: 'start' }],
    [{ op: 'start', rowVersion: 'abc' }],
    [{ op: 'start', rowVersion: RV, note: 'not allowed on start' }],
    [{ op: 'verify', rowVersion: RV, note: 'not allowed on verify' }],
    [{ op: 'done', rowVersion: RV }],
    [{ op: 'done', rowVersion: RV, note: '   ' }],
    [{ op: 'done', rowVersion: RV, note: 'x'.repeat(1001) }],
    [{ op: 'waive', rowVersion: RV, note: 'too short' }],
    [{ op: 'waive', rowVersion: RV, note: 'x'.repeat(501) }],
    [{ op: 'qc-reopen', rowVersion: RV }],
    [{ op: 'qc-reopen', rowVersion: RV, note: 'x'.repeat(501) }],
    [{ op: 'start', rowVersion: RV, to: 'DONE' }],
    [null],
  ])('bad PATCH body %j → 400 INVALID, no service call', async (body) => {
    as('super_admin');
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID');
    for (const service of SERVICES()) expect(service).not.toHaveBeenCalled();
  });

  it.each([
    [{ rowVersion: RV, category: 'NOPE', label: 'x' }],
    [{ rowVersion: RV, category: 'BODYWORK', label: '' }],
    [{ rowVersion: RV, category: 'BODYWORK', label: 'x'.repeat(301) }],
    [{ category: 'BODYWORK', label: 'x' }],
    [{ rowVersion: RV, category: 'BODYWORK', label: 'x', source: 'QC' }],
  ])('bad add body %j → 400 INVALID, nothing added', async (body) => {
    as('cce');
    const res = await add(body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID');
    expect(m.add).not.toHaveBeenCalled();
  });

  it('a non-uuid check id or action id → 404 before any service call', async () => {
    as('super_admin');
    expect((await add(undefined, 'x')).status).toBe(404);
    expect((await patch(BODIES.start, { id: 'x' })).status).toBe(404);
    expect((await patch(BODIES.start, { actionId: '42' })).status).toBe(404);
    for (const service of SERVICES()) expect(service).not.toHaveBeenCalled();
  });
});

describe('gates', () => {
  it('flag off → 404, no pool, no schema probe, no service', async () => {
    as('super_admin');
    m.flag.mockReturnValue(false);
    for (const res of [await add(), await patch(BODIES.verify)]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ success: false, error: 'Not found' });
    }
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    expect(m.schema).not.toHaveBeenCalled();
    for (const service of SERVICES()) expect(service).not.toHaveBeenCalled();
  });

  it('schema missing → 404', async () => {
    as('cce');
    m.schema.mockResolvedValue(false);
    expect((await add()).status).toBe(404);
    expect((await patch(BODIES.start)).status).toBe(404);
    expect(m.move).not.toHaveBeenCalled();
  });

  it('cross-origin → 403 and non-JSON → 415, before auth', async () => {
    as('cce');
    expect((await add(undefined, ID, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await patch(BODIES.start, {}, { 'content-type': 'text/plain' })).status).toBe(415);
    expect(m.user).not.toHaveBeenCalled();
  });

  it('rate limited → 429 with Retry-After, nothing written', async () => {
    as('cce');
    m.limit.mockResolvedValue({ allowed: false, resetIn: 1_500 });
    const res = await patch(BODIES.done);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('2');
    expect(m.limit).toHaveBeenCalledWith('preopen-write:5', expect.objectContaining({ max: 60 }));
    expect(m.move).not.toHaveBeenCalled();
  });
});
