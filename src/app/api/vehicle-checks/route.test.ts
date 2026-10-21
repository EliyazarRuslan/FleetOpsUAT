import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  perms: new Map<string, boolean>(),
  list: vi.fn(),
  detail: vi.fn(),
}));
vi.mock('@/lib/auth', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth')>()),
  getUserFromRequest: vi.fn(async () => m.user),
}));
vi.mock('@/server/fieldPermissions', async (orig) => ({
  ...(await orig<typeof import('@/server/fieldPermissions')>()),
  getPermissionMap: vi.fn(async () => m.perms),
}));
vi.mock('@/server/vehicleCondition/staffList', async (orig) => ({
  ...(await orig<typeof import('@/server/vehicleCondition/staffList')>()),
  listVehicleChecks: m.list,
}));
vi.mock('@/server/vehicleCondition/staffDetail', () => ({ getVehicleCheckDetail: m.detail }));

import { GET as LIST } from './route';
import { GET as DETAIL } from './[conditionId]/route';

const ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
const V2_MARKER = '__system__::__policy__::v2';
const as = (role: string) => { m.user = { userId: 1, email: 'a@b.c', role, branchId: null }; };
const list = (qs = '') => LIST(new NextRequest(`http://x/api/vehicle-checks${qs}`));
const detail = (id = ID) => DETAIL(new NextRequest(`http://x/api/vehicle-checks/${id}`), { params: Promise.resolve({ conditionId: id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.perms = new Map();
  as('cce');
  m.list.mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 50 });
  m.detail.mockResolvedValue({ condition: { id: ID } });
});

describe('vehicle-checks auth matrix', () => {
  it('401 when not signed in', async () => {
    m.user = null;
    expect((await list()).status).toBe(401);
    expect((await detail()).status).toBe(401);
  });

  it.each(['super_admin', 'branch_manager', 'cce', 'customer_service', 'rental_officer', 'traffic_controller', 'recovery_team'])(
    'legacy: %s may view list and detail', async (role) => {
      as(role);
      expect((await list()).status).toBe(200);
      expect((await detail()).status).toBe(200);
    },
  );

  it.each(['ccr', 'srt', 'driver', 'finance'])('legacy: %s is 403', async (role) => {
    as(role);
    expect((await list()).status).toBe(403);
    expect((await detail()).status).toBe(403);
    expect(m.list).not.toHaveBeenCalled();
    expect(m.detail).not.toHaveBeenCalled();
  });

  it('v2: deny-by-default, grant allows, super_admin always', async () => {
    m.perms = new Map([[V2_MARKER, true]]);
    expect((await list()).status).toBe(403);
    m.perms = new Map([[V2_MARKER, true], ['cce::vehicle-checks::__module__', true]]);
    expect((await list()).status).toBe(200);
    m.perms = new Map([[V2_MARKER, true]]);
    as('super_admin');
    expect((await detail()).status).toBe(200);
  });
});

describe('GET /api/vehicle-checks', () => {
  it('passes parsed filters and the page', async () => {
    const res = await list('?plate=snb%204821&agreement=AG-1&from=2026-10-01&to=2026-10-21&role=CHECK_IN&newDamage=1&page=3');
    expect(res.status).toBe(200);
    expect(m.list).toHaveBeenCalledWith({
      plate: 'snb 4821', agreement: 'AG-1', from: '2026-10-01', to: '2026-10-21', role: 'CHECK_IN', newDamage: '1', page: 3,
    });
  });

  it.each(['?role=OTHER', '?from=21-10-2026', '?page=0', '?newDamage=yes', '?unknown=1', `?plate=${'x'.repeat(51)}`])(
    '400 on %s', async (qs) => {
      expect((await list(qs)).status).toBe(400);
      expect(m.list).not.toHaveBeenCalled();
    },
  );

  it('500 and logs on failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.list.mockRejectedValueOnce(new Error('boom'));
    expect((await list()).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('GET /api/vehicle-checks/[conditionId]', () => {
  it('400 on a non-uuid id, 404 when missing', async () => {
    expect((await detail('nope')).status).toBe(400);
    m.detail.mockResolvedValueOnce(null);
    expect((await detail()).status).toBe(404);
  });

  it('returns the detail', async () => {
    const res = await detail();
    expect((await res.json()).data).toEqual({ condition: { id: ID } });
    expect(m.detail).toHaveBeenCalledWith(ID);
  });
});
