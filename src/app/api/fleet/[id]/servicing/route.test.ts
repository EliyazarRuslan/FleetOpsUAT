import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * PATCH /api/fleet/[id]/servicing — a CCE corrects Last Servicing on the Fleet
 * row. Pinned: the grant gate, the body rules, the above-odometer 409 and its
 * acknowledgement, and the exact columns + audit the happy path writes.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    requireModuleAction: vi.fn(),
    logRowDiffAudit: vi.fn(async () => {}),
    queries: [] as { text: string; inputs: Record<string, unknown> }[],
    results: [] as unknown[][],
    user: { userId: 7, email: 'cce@gbcr.sg', role: 'cce' },
  };
});

function makeRequest() {
  const inputs: Record<string, unknown> = {};
  const req = {
    input: vi.fn((name: string, _type: unknown, value: unknown) => {
      inputs[name] = value;
      return req;
    }),
    query: vi.fn(async (text: string) => {
      m.queries.push({ text, inputs });
      return { recordset: m.results.shift() ?? [], rowsAffected: [1] };
    }),
  };
  return req;
}

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logRowDiffAudit: m.logRowDiffAudit }));
vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => ({ request: () => makeRequest() })),
  sql: {
    VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int', DateTime2: 'DateTime2',
  },
}));

import { PATCH, GET } from './route';

const ROW = {
  id: 'SGB1234A', vehicle_no: 'SGB1234A',
  last_servicing_mileage: '119,628', last_servicing_date: '2026-08-01',
  servicing_interval_km: '10000', servicing_interval_months: '8',
};

function patch(body: unknown, id = 'SGB1234A') {
  const req = new NextRequest(`http://x/api/fleet/${id}/servicing`, {
    method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
  return PATCH(req, { params: Promise.resolve({ id }) });
}

const GOOD = { lastServicingMileage: 116000, lastServicingDate: '2026-09-20', reason: 'Workshop invoice shows 116,000 km on 20 Sep.' };

beforeEach(() => {
  vi.clearAllMocks();
  m.queries.length = 0;
  m.results.length = 0;
  m.requireModuleAction.mockResolvedValue(m.user);
});

describe('PATCH /api/fleet/[id]/servicing', () => {
  it('403 without the correct-servicing grant', async () => {
    m.requireModuleAction.mockRejectedValueOnce(new m.AuthError('Insufficient permissions', 403));
    const res = await patch(GOOD);
    expect(res.status).toBe(403);
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'fleet-listing', 'correct-servicing', expect.objectContaining({ legacyRoles: expect.arrayContaining(['cce']) }));
    expect(m.queries).toHaveLength(0);
  });

  it('400 on a future date or a short reason', async () => {
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expect((await patch({ ...GOOD, lastServicingDate: future })).status).toBe(400);
    expect((await patch({ ...GOOD, reason: 'typo' })).status).toBe(400);
    expect((await patch({ ...GOOD, lastServicingMileage: 1_000_000 })).status).toBe(400);
    expect(m.queries).toHaveLength(0);
  });

  it('404 when the fleet row is unknown', async () => {
    m.results.push([]);
    expect((await patch(GOOD)).status).toBe(404);
  });

  it('409 with the latest odometer when the mileage is above it and not acknowledged', async () => {
    m.results.push([ROW], [{ odometer_km: 115_438, captured_at: new Date('2026-10-07T01:00:00Z') }]);
    const res = await patch(GOOD);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('Mileage is above the latest odometer reading (115,438 km). Confirm to proceed.');
    expect(body.latestOdometerKm).toBe(115_438);
    expect(m.queries.filter((q) => /UPDATE/i.test(q.text))).toHaveLength(0);
    expect(m.logRowDiffAudit).not.toHaveBeenCalled();
  });

  it('200 above the odometer once acknowledged', async () => {
    m.results.push([ROW], [{ odometer_km: 115_438, captured_at: new Date() }]);
    const res = await patch({ ...GOOD, acknowledgeAboveOdometer: true });
    expect(res.status).toBe(200);
    expect(m.queries.some((q) => /UPDATE fc_fleet_listing/.test(q.text))).toBe(true);
  });

  it('writes the figures, the provenance, the derived next servicing, the mirror and the audit', async () => {
    m.results.push([ROW], [{ odometer_km: 116_438, captured_at: new Date() }]);
    const res = await patch(GOOD);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      lastServicingMileage: '116000', lastServicingDate: '2026-09-20',
      nextServicingMileage: '126000', nextServicingDate: '2027-05-20',
      lastServicingSource: 'MANUAL', lastServicingEditedBy: 'cce@gbcr.sg', lastServicingEditReason: GOOD.reason,
    });

    const update = m.queries.find((q) => /UPDATE fc_fleet_listing/.test(q.text));
    expect(update).toBeDefined();
    expect(update!.text).toMatch(/last_servicing_source = 'MANUAL'/);
    expect(update!.text).toMatch(/last_servicing_edited_at = GETDATE\(\)/);
    expect(update!.text).toMatch(/WHERE id = @id/);
    expect(update!.inputs).toMatchObject({
      id: 'SGB1234A', lastKm: '116000', lastDate: '2026-09-20', nextKm: '126000', nextDate: '2027-05-20',
      editedBy: 'cce@gbcr.sg', reason: GOOD.reason,
    });

    const mirror = m.queries.find((q) => /UPDATE s SET/.test(q.text) && /vehicle_servicing/.test(q.text));
    expect(mirror).toBeDefined();
    expect(mirror!.inputs).toMatchObject({ plate: 'SGB1234A', lastKm: 116000, nextKm: 126000 });

    expect(m.logRowDiffAudit).toHaveBeenCalledTimes(1);
    const [actor, mod, table, recordId, patchArg, existing, fieldMap, summary] = m.logRowDiffAudit.mock.calls[0] as unknown[];
    expect(actor).toBe(m.user);
    expect([mod, table, recordId]).toEqual(['fleet-listing', 'fc_fleet_listing', 'SGB1234A']);
    expect(patchArg).toEqual({ lastServicingMileage: '116000', lastServicingDate: '2026-09-20' });
    expect(existing).toEqual({ lastServicingMileage: '119,628', lastServicingDate: '2026-08-01' });
    expect(fieldMap).toEqual({ lastServicingMileage: 'last_servicing_mileage', lastServicingDate: 'last_servicing_date' });
    expect(summary).toBe(`Last servicing corrected 119,628 → 116,000 km (2026-08-01 → 2026-09-20) — ${GOOD.reason}`);
  });

  it('keeps next servicing untouched when the interval is unusable', async () => {
    m.results.push([{ ...ROW, servicing_interval_km: '#N/A', servicing_interval_months: null }], []);
    const res = await patch(GOOD);
    expect(res.status).toBe(200);
    const update = m.queries.find((q) => /UPDATE fc_fleet_listing/.test(q.text))!;
    expect(update.text).not.toMatch(/next_servicing/);
    expect(update.inputs).not.toHaveProperty('nextKm');
  });
});

describe('GET /api/fleet/[id]/servicing', () => {
  it('returns the latest USER odometer for the plate as the dialog hint', async () => {
    m.results.push([ROW], [{ odometer_km: 116_438, captured_at: new Date('2026-10-07T01:00:00Z') }]);
    const req = new NextRequest('http://x/api/fleet/SGB1234A/servicing');
    const res = await GET(req, { params: Promise.resolve({ id: 'SGB1234A' }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { latestOdometerKm: 116_438, latestOdometerAt: '2026-10-07T01:00:00.000Z' },
    });
    const q = m.queries.find((x) => /fc_vehicle_readings/.test(x.text))!;
    expect(q.text).toMatch(/role = 'USER'/);
    expect(q.inputs.plate).toBe('SGB1234A');
  });
});
