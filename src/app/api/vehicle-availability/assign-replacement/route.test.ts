import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  getPool: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 403; } }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/lib/sgTime', () => ({ todaySg: () => '2026-09-28' }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(async () => {}) }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: vi.fn(async () => null) } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/detailing/rentalState', () => ({
  findRentalLaneJobsByCover: vi.fn(async () => []),
  recordRentalStateFlip: vi.fn(async () => {}),
}));
vi.mock('@/server/replacements/chain', () => ({
  resolveRoot: vi.fn(),
  getOpenCoversOf: vi.fn(),
  getActiveCover: vi.fn(),
  releasePreviousCover: vi.fn(),
  releaseOtherCovers: vi.fn(),
  recordAssignment: vi.fn(),
  closeCoverEvents: vi.fn(),
  reconcileCoverRow: vi.fn(),
}));

import * as chain from '@/server/replacements/chain';
import { POST } from './route';

function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  const queries: string[] = [];
  const pool = {
    queries,
    request: vi.fn(() => {
      const c = {
        input: vi.fn(() => c),
        query: vi.fn(async (sqlText: string) => {
          queries.push(sqlText);
          return { recordset: rowsList[i++] || [], rowsAffected: [1] };
        }),
      };
      return c;
    }),
  };
  return pool;
}
const req = (body: unknown) =>
  new NextRequest('http://x/api/vehicle-availability/assign-replacement', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
const row = (vehicle_no: string, status: string) => [{ vehicle_no, status, make_model: null, location: null }];

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ email: 'cce@x', userId: 'u1', roles: ['cce'] });
  vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'root', root: 'SGB2B' });
  vi.mocked(chain.getActiveCover).mockResolvedValue(null);
  vi.mocked(chain.reconcileCoverRow).mockResolvedValue(['SGA1A', 'SGB2B']);
});

describe('POST assign-replacement coverMode', () => {
  it('extend: does not reset the availability row or the pool primary', async () => {
    const pool = makePool([row('SGZ9Z', 'Replacement'), [{ customer_name: 'ABC' }], [], [{ id: 'p1' }]]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);

    const res = await POST(req({ id: 5, replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { coverMode: 'extend', root: 'SGB2B' } });
    expect(pool.queries.some((q) => q.includes("SET status = 'Reserved For Replacement'"))).toBe(false);
    expect(pool.queries.some((q) => q.includes('UPDATE fc_detailing_jobs'))).toBe(true);
    expect(chain.closeCoverEvents).not.toHaveBeenCalled();
    expect(chain.recordAssignment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      rootVehicle: 'SGB2B', coveringVehicle: 'SGZ9Z', source: 'AVAILABILITY',
    }));
    expect(chain.reconcileCoverRow).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z');
  });

  it('swap: closes other roots then runs the normal assign', async () => {
    const pool = makePool([row('SGZ9Z', 'Replacement'), [{ customer_name: 'ABC' }], [], [], []]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);

    const res = await POST(req({ id: 5, replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN', coverMode: 'swap', releasedStatus: 'Workshop' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { coverMode: 'swap' } });
    expect(chain.closeCoverEvents).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z', ['SGA1A'], 'cce@x', 'Workshop');
    expect(pool.queries.some((q) => q.includes("SET status = 'Reserved For Replacement'"))).toBe(true);
  });

  it('first cover: plain assign, mode none', async () => {
    m.getPool.mockResolvedValue(makePool([row('SGZ9Z', 'Available'), [{ customer_name: 'ABC' }], [], [], []]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
    const res = await POST(req({ id: 5, replacementFor: 'SGB2B' }));
    expect(await res.json()).toMatchObject({ data: { coverMode: 'none', root: 'SGB2B' } });
    expect(chain.reconcileCoverRow).not.toHaveBeenCalled();
  });

  it('409 on duplicate root', async () => {
    m.getPool.mockResolvedValue(makePool([row('SGZ9Z', 'Replacement')]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGB2B', assignedAt: null }]);
    const res = await POST(req({ id: 5, replacementFor: 'SGB2B' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('SGZ9Z already covers SGB2B');
  });

  it('400 on ambiguous target', async () => {
    m.getPool.mockResolvedValue(makePool([row('SGZ9Z', 'Available')]));
    vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'ambiguous', roots: ['SGA1A', 'SGB2B'] });
    const res = await POST(req({ id: 5, replacementFor: 'SGY8Y' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('SGY8Y covers SGA1A, SGB2B — pick which one');
  });

  it('400 on self-cover', async () => {
    m.getPool.mockResolvedValue(makePool([row('SGB2B', 'Available')]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
    const res = await POST(req({ id: 5, replacementFor: 'SGB2B' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('SGB2B cannot cover itself');
  });
});
