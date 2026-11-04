import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), flag: vi.fn(), schema: vi.fn(), limit: vi.fn(), readPool: vi.fn(), pool: vi.fn(), confirm: vi.fn(),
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
    requirePrincipalAction: async (user: User, _module: string, _action: string, opts: Opts) => {
      if (!legacy(user, opts)) throw new AuthError('Insufficient permissions', 403);
      return user;
    },
  };
});
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.limit }));
vi.mock('@/server/preopen/vehicleStatus', () => ({ confirmPreopenVehicleStatus: m.confirm }));

import { AuthError } from '@/lib/auth';
import { PreopenError } from '@/server/preopen/errors';
import { POST } from './[id]/vehicle-status/route';

const ID = '33333333-3333-4333-8333-333333333333';
const RV = '0x00000000000007D1';
const WRITE_POOL = { tag: 'write' };
const DETAIL = { id: ID, rowVersion: '0x00000000000007D2', confirmedStatus: 'Pending QC' };
const BODY = { rowVersion: RV, status: 'Pending QC' };

const as = (role: string) =>
  m.user.mockResolvedValue({ userId: 5, email: `${role}@gb.com`, fullName: `The ${role}`, role, roles: [role], branchId: null });

const post = (body: unknown = BODY, id = ID) => POST(new NextRequest(`http://localhost/api/pre-open/${id}/vehicle-status`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost' },
  body: JSON.stringify(body),
}), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
  m.pool.mockResolvedValue(WRITE_POOL);
  m.limit.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.confirm.mockResolvedValue(DETAIL);
  as('cce');
});

describe('POST /api/pre-open/[id]/vehicle-status', () => {
  it('a cce confirms the status: 200 with the fresh detail, on the write pool', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(DETAIL);
    expect(m.confirm).toHaveBeenCalledWith(WRITE_POOL, ID, BODY, expect.objectContaining({ userId: 5 }));
  });

  it('needs preopen:manage-actions (a qc_lead → 403)', async () => {
    as('qc_lead');
    expect((await post()).status).toBe(403);
    expect(m.confirm).not.toHaveBeenCalled();
  });

  it('maps NOT_ON_REGISTER to 409 and a field-permission AuthError to 403', async () => {
    m.confirm.mockRejectedValueOnce(new PreopenError('NOT_ON_REGISTER', 'SBZ1234A is not on the register'));
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'NOT_ON_REGISTER' });
    m.confirm.mockRejectedValueOnce(new AuthError('No permission to edit: status', 403));
    expect((await post()).status).toBe(403);
  });

  it('refuses a bad body (400) or a bad id (404) before the service', async () => {
    expect((await post({ ...BODY, status: 'Rented' })).status).toBe(400);
    expect((await post({ ...BODY, extra: 1 })).status).toBe(400);
    expect((await post({ status: 'Available' })).status).toBe(400);
    expect((await post(BODY, 'not-a-uuid')).status).toBe(404);
    expect(m.confirm).not.toHaveBeenCalled();
  });

  it('flag off → 404, no pool opened', async () => {
    m.flag.mockReturnValue(false);
    expect((await post()).status).toBe(404);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.pool).not.toHaveBeenCalled();
    expect(m.confirm).not.toHaveBeenCalled();
  });

  it('schema absent → 404, no service call', async () => {
    m.schema.mockResolvedValue(false);
    expect((await post()).status).toBe(404);
    expect(m.confirm).not.toHaveBeenCalled();
  });
});
