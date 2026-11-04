import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(), pool: vi.fn(), send: vi.fn(),
  /** Extra catalog grants on top of the legacy defaults, as `role:action`. */
  grants: new Set<string>(),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: m.pool, sql: {} }));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getUserFromRequest: () => m.user(),
}));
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
vi.mock('@/server/preopen/workshop', () => ({ sendToWorkshop: m.send }));

import { PreopenError } from '@/server/preopen/errors';
import { POST } from './[id]/workshop/route';

const ID = '33333333-3333-4333-8333-333333333333';
const AID = '44444444-4444-4444-8444-444444444444';
const RV = '0x00000000000007D1';
const WRITE_POOL = { tag: 'write' };
const SENT = { check: { id: ID, rowVersion: '0x00000000000007D2' }, workshopJobId: 'job-w1', vendor: null };
const BODY = { rowVersion: RV, actionIds: [AID], workshopName: 'Bodyshop A' };

const as = (role: string) =>
  m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, fullName: `The ${role}`, role, roles: [role], branchId: null });

const post = (body: unknown = BODY, id = ID) => POST(new NextRequest(`http://localhost/api/pre-open/${id}/workshop`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost' },
  body: JSON.stringify(body),
}), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.grants.clear();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
  m.pool.mockResolvedValue(WRITE_POOL);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.send.mockResolvedValue(SENT);
  as('cce');
});

describe('POST /api/pre-open/[id]/workshop', () => {
  it('a cce sends the actions: 201 with { check, workshopJobId, vendor } on the write pool', async () => {
    const res = await post({ ...BODY, vendorId: 'v1' });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual(SENT);
    expect(m.send).toHaveBeenCalledWith(WRITE_POOL, ID, { ...BODY, vendorId: 'v1' }, expect.objectContaining({ userId: 5 }));
  });

  it('needs preopen:workshop (a qc_lead → 403)', async () => {
    as('qc_lead');
    expect((await post()).status).toBe(403);
    expect(m.send).not.toHaveBeenCalled();
  });

  it('needs workshop::check-in on top (admin_team holds preopen:workshop but not check-in → 403)', async () => {
    as('admin_team');
    expect((await post()).status).toBe(403);
    m.grants.add('admin_team:check-in');
    expect((await post()).status).toBe(201);
  });

  it('a vendor also needs workshop::status-change', async () => {
    as('admin_team');
    m.grants.add('admin_team:check-in');
    expect((await post({ ...BODY, vendorId: 'v1' })).status).toBe(403);
    m.grants.add('admin_team:status-change');
    expect((await post({ ...BODY, vendorId: 'v1' })).status).toBe(201);
  });

  it('maps WORKSHOP_ACTIVE to 409 with the active job id', async () => {
    m.send.mockRejectedValue(new PreopenError('WORKSHOP_ACTIVE', 'busy', undefined, { workshopJobId: 'job-old' }));
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'WORKSHOP_ACTIVE', workshopJobId: 'job-old' });
  });

  it('refuses a bad body (400) or a bad id (404) before the service', async () => {
    expect((await post({ ...BODY, actionIds: [] })).status).toBe(400);
    expect((await post({ ...BODY, actionIds: ['nope'] })).status).toBe(400);
    expect((await post(BODY, 'not-a-uuid')).status).toBe(404);
    expect(m.send).not.toHaveBeenCalled();
  });

  it('flag off → 404, no pool opened', async () => {
    m.flag.mockReturnValue(false);
    expect((await post()).status).toBe(404);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });
});
