import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  getPool: vi.fn(),
  changeVehicleStatus: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 403; } }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool, sql: { NVarChar: () => 'NVarChar' } }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(async () => {}) }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/replacements/chain', () => ({ releaseCoverForRoot: vi.fn(), getOpenCoversOf: vi.fn() }));
import * as chain from '@/server/replacements/chain';
import { POST } from './route';

function makePool() {
  const queries: string[] = [];
  return {
    queries,
    request: vi.fn(() => {
      const c = {
        input: vi.fn(() => c),
        query: vi.fn(async (s: string) => { queries.push(s); return { recordset: [], rowsAffected: [1] }; }),
      };
      return c;
    }),
  };
}
const req = (body: unknown) =>
  new NextRequest('http://x/api/fleet/replacements/release-root', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ email: 'cce@x', userId: 'u1' });
  m.findUnique.mockResolvedValue({ id: 'v1' });
});

describe('POST release-root', () => {
  it('404 when the cover does not hold that root', async () => {
    m.getPool.mockResolvedValue(makePool());
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
    const res = await POST(req({ vehicle: 'SGZ9Z', root: 'SGA1A' }));
    expect(res.status).toBe(404);
    expect(chain.releaseCoverForRoot).not.toHaveBeenCalled();
  });

  it("partial release: closes the root, clears that root's job, no canonical sync", async () => {
    const pool = makePool();
    m.getPool.mockResolvedValue(pool);
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([
      { eventId: 1, rootVehicle: 'SGA1A', assignedAt: null },
      { eventId: 2, rootVehicle: 'SGB2B', assignedAt: null },
    ]);
    vi.mocked(chain.releaseCoverForRoot).mockResolvedValue({ remainingRoots: ['SGB2B'] });

    const res = await POST(req({ vehicle: 'sgz9z', root: 'sga1a', releasedStatus: 'Available' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { remainingRoots: ['SGB2B'], fullyReleased: false } });
    expect(chain.releaseCoverForRoot).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z', 'SGA1A', { releasedBy: 'cce@x', releasedStatus: 'Available' });
    expect(pool.queries.some((q) => q.includes('UPDATE fc_detailing_jobs') && q.includes('vehicle_number'))).toBe(true);
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
  });

  it('last root: canonical status syncs like unassign', async () => {
    m.getPool.mockResolvedValue(makePool());
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);
    vi.mocked(chain.releaseCoverForRoot).mockResolvedValue({ remainingRoots: [] });

    const res = await POST(req({ vehicle: 'SGZ9Z', root: 'SGA1A', releasedStatus: 'Workshop' }));
    expect(await res.json()).toEqual({ success: true, data: { remainingRoots: [], fullyReleased: true } });
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(expect.objectContaining({ vehicleId: 'v1', newCode: 'WORKSHOP', source: 'REPLACEMENT_POOL' }));
  });

  it('400 on a bad body', async () => {
    const res = await POST(req({ vehicle: 'SGZ9Z' }));
    expect(res.status).toBe(400);
  });
});
