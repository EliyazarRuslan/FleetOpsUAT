import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  canViewModule: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/fieldPermissions', () => ({ canViewModule: m.canViewModule }));

import { GET } from './route';
import { REGISTER_COUNT_SOURCES } from './registerCounts';

/** Pool whose COUNT query returns `byTable[table]` (or throws when it's an Error). */
function makePool(byTable: Record<string, number | Error>) {
  const query = vi.fn(async (text: string) => {
    const hit = Object.entries(byTable).find(([table]) => text.includes(table));
    if (hit && hit[1] instanceof Error) throw hit[1];
    return { recordset: [{ n: hit ? hit[1] : 0 }] };
  });
  return { pool: { request: () => ({ query }) }, query };
}

const req = () => new NextRequest('http://localhost/api/fleet/tab-counts');

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 1, role: 'cce' });
  m.canViewModule.mockResolvedValue(true);
});

describe('GET /api/fleet/tab-counts', () => {
  it('401 without a session', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('returns a count for every register tab, read-only', async () => {
    const { pool, query } = makePool({ fc_recall_campaigns: 4, fc_obu_records: 12 });
    m.getReadPool.mockResolvedValue(pool);
    const body = await (await GET(req())).json();
    expect(body.success).toBe(true);
    expect(Object.keys(body.data).sort()).toEqual(Object.keys(REGISTER_COUNT_SOURCES).sort());
    expect(body.data).toMatchObject({ recalls: 4, obu: 12, vep: 0, avp: 0 });
    for (const [text] of query.mock.calls) expect(text).toMatch(/^SELECT COUNT\(\*\)/);
  });

  it('uses the same view permission as each tab and leaves out registers the user cannot view', async () => {
    m.canViewModule.mockImplementation(async (_roles: string[], module: string) => module !== 'recalls');
    m.getReadPool.mockResolvedValue(makePool({}).pool);
    const body = await (await GET(req())).json();
    expect(body.data).not.toHaveProperty('recalls');
    expect(body.data).toHaveProperty('vep', 0);
    expect(m.canViewModule).toHaveBeenCalledWith(['cce'], 'fmp');
    expect(m.canViewModule).toHaveBeenCalledWith(['cce'], 'lta');
  });

  it('a failing count drops only that register', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getReadPool.mockResolvedValue(makePool({ fc_car_track: new Error('Invalid object name') }).pool);
    const body = await (await GET(req())).json();
    expect(body.data).not.toHaveProperty('car-track');
    expect(body.data).toHaveProperty('avp', 0);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('counts VEP over both legacy tables like the tab does', () => {
    expect(REGISTER_COUNT_SOURCES.vep.sql).toMatch(/fc_vep_records[\s\S]*FULL OUTER JOIN fc_malaysia_vep/);
  });
});
