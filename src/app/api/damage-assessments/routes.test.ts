import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(),
  list: vi.fn(), open: vi.fn(), get: vi.fn(), save: vi.fn(), approve: vi.fn(), sendBack: vi.fn(), ready: vi.fn(), reopen: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(async () => ({})), sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
// Legacy-mode policy: the call site's legacyRoles decide (super_admin is always in them).
vi.mock('@/server/accessControl', async () => {
  const { AuthError } = await import('@/lib/auth');
  return {
    requirePrincipalAction: async (user: { roles: string[] }, _module: string, _action: string, opts: { legacyRoles?: string[] }) => {
      if (!user.roles.some((r) => opts.legacyRoles?.includes(r))) throw new AuthError('Insufficient permissions', 403);
      return user;
    },
  };
});
vi.mock('@/lib/damageBilling/flag', () => ({ damageBillingEnabled: m.flag }));
vi.mock('@/server/damageBilling/schema', () => ({ hasDamageBillingSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/damageBilling/assessmentList', () => ({ listToAssess: m.list }));
vi.mock('@/server/damageBilling/assessments', () => ({
  openAssessment: m.open, getAssessment: m.get, saveAssessment: m.save, approveRaise: m.approve, sendBack: m.sendBack, markReady: m.ready,
  reopenAssessment: m.reopen,
}));

import { DamageBillingError } from '@/server/damageBilling/errors';
import { GET as LIST, POST as OPEN } from './route';
import { GET as DETAIL, PATCH as SAVE } from './[id]/route';
import { POST as APPROVE } from './[id]/approve/route';
import { POST as SEND_BACK } from './[id]/send-back/route';
import { POST as READY } from './[id]/ready/route';
import { POST as REOPEN } from './[id]/reopen/route';

const BASE = 'http://localhost/api/damage-assessments';
const ID = '33333333-3333-4333-8333-333333333333';
const COND = '11111111-1111-4111-8111-111111111111';
const RV = '0x00000000000007D1';
const as = (role: string) => m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, role, roles: [role], branchId: null });
const params = (id = ID) => ({ params: Promise.resolve({ id }) });
const write = (url: string, method: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(url, {
  method,
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost', ...headers },
  body: JSON.stringify(body),
});
const SAVE_BODY = { rowVersion: RV, priceTable: 'ASIAN', mileageAllowanceKm: 1000, lineEdits: [{ lineKey: 'SCRATCH', amount: 200, reason: 'goodwill' }] };

type Call = () => Promise<Response>;
const ROUTES: Record<string, Call> = {
  list: () => LIST(new NextRequest(`${BASE}?filter=needs-manager&page=2`)),
  open: () => OPEN(write(BASE, 'POST', { conditionId: COND })),
  detail: () => DETAIL(new NextRequest(`${BASE}/${ID}`), params()),
  save: () => SAVE(write(`${BASE}/${ID}`, 'PATCH', SAVE_BODY), params()),
  approve: () => APPROVE(write(`${BASE}/${ID}/approve`, 'POST', { rowVersion: RV }), params()),
  sendBack: () => SEND_BACK(write(`${BASE}/${ID}/send-back`, 'POST', { rowVersion: RV, note: 'Use list price' }), params()),
  ready: () => READY(write(`${BASE}/${ID}/ready`, 'POST', { rowVersion: RV }), params()),
  reopen: () => REOPEN(write(`${BASE}/${ID}/reopen`, 'POST', { rowVersion: RV }), params()),
};

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  for (const fn of [m.list, m.get, m.save, m.approve, m.sendBack, m.ready, m.reopen]) fn.mockResolvedValue({ id: ID });
  m.open.mockResolvedValue({ created: true, assessment: { id: ID } });
});

describe('permission matrix', () => {
  // [route, cce, admin_team, manager, ccr, super_admin]
  const MATRIX: [string, number, number, number, number, number][] = [
    ['list', 200, 200, 200, 403, 200],
    ['detail', 200, 200, 200, 403, 200],
    ['open', 201, 201, 403, 403, 201],
    ['save', 200, 200, 403, 403, 200],
    ['ready', 200, 200, 403, 403, 200],
    ['reopen', 200, 200, 403, 403, 200],
    ['approve', 403, 403, 200, 403, 200],
    ['sendBack', 403, 403, 200, 403, 200],
  ];
  const ROLES = ['cce', 'admin_team', 'manager', 'ccr', 'super_admin'];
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
  it('flag off → 404 on every route, nothing touched', async () => {
    as('super_admin');
    m.flag.mockReturnValue(false);
    for (const call of Object.values(ROUTES)) expect((await call()).status).toBe(404);
    expect(m.list).not.toHaveBeenCalled();
    expect(m.open).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });
  it('schema missing → 404', async () => {
    as('cce');
    m.schema.mockResolvedValue(false);
    expect((await ROUTES.list()).status).toBe(404);
    expect((await ROUTES.save()).status).toBe(404);
  });
});

describe('writes', () => {
  it('cross-origin → 403, non-JSON → 415, before auth', async () => {
    as('cce');
    expect((await SAVE(write(`${BASE}/${ID}`, 'PATCH', SAVE_BODY, { origin: 'https://evil.example' }), params())).status).toBe(403);
    expect((await OPEN(write(BASE, 'POST', { conditionId: COND }, { 'content-type': 'text/plain' }))).status).toBe(415);
    expect(m.user).not.toHaveBeenCalled();
  });

  it('rate limited → 429 with Retry-After', async () => {
    as('cce');
    m.limit.mockResolvedValue({ allowed: false, resetIn: 12_500 });
    const res = await ROUTES.save();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('13');
    expect(m.save).not.toHaveBeenCalled();
    expect(m.limit).toHaveBeenCalledWith('damage-assess-write:5', expect.objectContaining({ max: expect.any(Number) }));
  });

  it('open: existing → 200; bad conditionId → 400', async () => {
    as('cce');
    m.open.mockResolvedValue({ created: false, assessment: { id: ID } });
    expect((await ROUTES.open()).status).toBe(200);
    expect(m.open).toHaveBeenCalledWith({}, COND, { userId: 5, email: 'cce@gb.com', fullName: undefined });
    expect((await OPEN(write(BASE, 'POST', { conditionId: 'nope' }))).status).toBe(400);
  });

  it('save passes the parsed body (defaults filled) and the actor', async () => {
    as('cce');
    const res = await ROUTES.save();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(m.save).toHaveBeenCalledWith({}, ID, expect.objectContaining({
      rowVersion: RV, priceTable: 'ASIAN', mileageAllowanceKm: 1000, manualLines: [], removedLines: [], panelOverrides: {},
    }), expect.objectContaining({ userId: 5 }));
  });

  it.each([
    [{ ...SAVE_BODY, rowVersion: 'stale' }],
    [{ ...SAVE_BODY, priceTable: 'ANY' }],
    [{ ...SAVE_BODY, lineEdits: [{ lineKey: 'SCRATCH', amount: -5 }] }],
    [{ ...SAVE_BODY, manualLines: [{ label: 'Tow', amount: 10, reason: '' }] }],
    [{ ...SAVE_BODY, removedLines: [{ lineKey: 'FUEL', reason: '' }] }],
    [{ ...SAVE_BODY, extra: true }],
  ])('bad save body → 400 with issues', async (body) => {
    as('cce');
    const res = await SAVE(write(`${BASE}/${ID}`, 'PATCH', body), params());
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID');
    expect(m.save).not.toHaveBeenCalled();
  });

  it('M5 #11: reopen passes the rowVersion and the actor; a bad body is 400', async () => {
    as('cce');
    expect((await ROUTES.reopen()).status).toBe(200);
    expect(m.reopen).toHaveBeenCalledWith({}, ID, RV, expect.objectContaining({ userId: 5 }));
    expect((await REOPEN(write(`${BASE}/${ID}/reopen`, 'POST', { rowVersion: 'x' }), params())).status).toBe(400);
  });

  it('M5: save passes stickerPanels and a hand-set customer code through', async () => {
    as('cce');
    await SAVE(write(`${BASE}/${ID}`, 'PATCH', { ...SAVE_BODY, stickerPanels: 3, customerCode: 'C042' }), params());
    expect(m.save).toHaveBeenCalledWith({}, ID, expect.objectContaining({ stickerPanels: 3, customerCode: 'C042' }), expect.anything());
  });

  it('send-back needs a note', async () => {
    as('manager');
    expect((await SEND_BACK(write(`${BASE}/${ID}/send-back`, 'POST', { rowVersion: RV, note: ' ' }), params())).status).toBe(400);
  });

  it('a non-uuid id is 404 before any read', async () => {
    as('cce');
    expect((await DETAIL(new NextRequest(`${BASE}/x`), params('x'))).status).toBe(404);
    expect(m.get).not.toHaveBeenCalled();
  });
});

describe('error mapping', () => {
  it('version mismatch → 409 CONFLICT', async () => {
    as('cce');
    m.save.mockRejectedValue(new DamageBillingError('CONFLICT', 'Someone else changed this assessment'));
    const res = await ROUTES.save();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: 'CONFLICT' });
  });

  it('store validation issues are passed through as 400', async () => {
    as('cce');
    m.save.mockRejectedValue(new DamageBillingError('INVALID', 'give a reason', [{ path: 'lineEdits.0', message: 'give a reason' }]));
    expect(await (await ROUTES.save()).json()).toMatchObject({ code: 'INVALID', issues: [{ path: 'lineEdits.0' }] });
  });

  it('unexpected errors → 500 without echoing internals', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    as('cce');
    m.get.mockRejectedValue(new Error('Login failed for user sa at 10.0.0.5'));
    const res = await ROUTES.detail();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('10.0.0.5');
    err.mockRestore();
  });

  it('list query is validated', async () => {
    as('cce');
    expect((await LIST(new NextRequest(`${BASE}?filter=bogus`))).status).toBe(400);
    expect((await ROUTES.list()).status).toBe(200);
    expect(m.list).toHaveBeenCalledWith({}, { filter: 'needs-manager', page: 2 });
  });
});
