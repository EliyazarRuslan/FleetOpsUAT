import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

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
    getUserFromRequest: vi.fn(),
    requireRole: vi.fn(),
    getReadPool: vi.fn(),
    getPool: vi.fn(),
    logPatchAudit: vi.fn(),
    changeVehicleStatus: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: {
    VarChar: Object.assign(() => 'VarChar', {}),
    NVarChar: Object.assign(() => 'NVarChar', {}),
    Int: 'Int',
    Date: 'Date',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit }));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: vi.fn(async (_r: unknown, _m: unknown, fields: Record<string, string>) => ({ allowed: fields, denied: [] })),
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
// Access Control v2 helpers gate the same way requireRole did (AuthError
// 401/403), so the existing scenarios drive them through the same mock.
vi.mock('@/server/accessControl', () => ({
  requireModuleView: (req: unknown) => m.requireRole(req, []),
  requireModuleCreate: (req: unknown) => m.requireRole(req, []),
  requireModuleAction: (req: unknown) => m.requireRole(req, []),
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/replacements/chain', () => ({
  resolveRootVehicle: vi.fn(),
  getActiveCover: vi.fn(),
  releasePreviousCover: vi.fn(),
  releaseOtherCovers: vi.fn(),
  recordAssignment: vi.fn(),
  releaseCoverEvents: vi.fn(),
}));

import { GET, POST } from './route';

function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rowsList[i++] || [] })),
      };
      return c;
    }),
  };
}

/** Read pool that records every bound input and the SQL text it was handed. */
function makeRecordingReadPool() {
  const queries: string[] = [];
  const inputs: Array<[string, unknown]> = [];
  return {
    queries,
    inputs,
    pool: {
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn((name: string, _type: unknown, value?: unknown) => {
            inputs.push([name, value]);
            return c;
          }),
          query: vi.fn(async (text: string) => {
            queries.push(text);
            return { recordset: [] };
          }),
        };
        return c;
      }),
    },
  };
}

function postReq(body: unknown) {
  return new NextRequest('http://localhost/api/fleet/replacements', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireRole.mockResolvedValue({ userId: 1, email: 'ops@x.com', role: 'rental_officer' });
});

describe('POST /api/fleet/replacements', () => {
  it('403 when role is not allowed', async () => {
    m.requireRole.mockRejectedValueOnce(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(postReq({ vehicle: 'SBA1234X' }));
    expect(res.status).toBe(403);
  });

  it('400 when vehicle is missing', async () => {
    const res = await POST(postReq({ makeModel: 'HIACE' }));
    expect(res.status).toBe(400);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('409 when the plate is already in the Replacement Pool', async () => {
    m.getPool.mockResolvedValue(makePool([[{ id: 'rp_1' }]]));
    const res = await POST(postReq({ vehicle: 'sba1234x' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain('Replacement Pool');
  });

  it('409 when the plate is in the Vehicle Availability register', async () => {
    m.getPool.mockResolvedValue(makePool([[], [{ id: 42 }]]));
    const res = await POST(postReq({ vehicle: 'SBA1234X' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain('Vehicle Availability');
  });

  it('201 happy path — inserts with rp_ id and Available default status', async () => {
    m.getPool.mockResolvedValue(makePool([[], [], []]));
    const res = await POST(postReq({ vehicle: ' sba1234x ', makeModel: 'HIACE', mileage: 12000 }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.id).toMatch(/^rp_[0-9a-f]{24}$/);
  });

  it('binds an optional category into the INSERT', async () => {
    const rec = makeRecordingReadPool();
    m.getPool.mockResolvedValue(rec.pool);
    const res = await POST(postReq({ vehicle: 'SBA1234X', category: 'Band A' }));
    expect(res.status).toBe(201);
    expect(rec.inputs).toContainEqual(['category', 'Band A']);
    expect(rec.queries.find((q) => q.includes('INSERT INTO fc_replacement_pool'))).toContain('category');
  });
});

describe('GET /api/fleet/replacements — search predicate', () => {
  function getReq(query: string) {
    return new NextRequest(`http://localhost/api/fleet/replacements${query}`);
  }

  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'ops@x.com', role: 'rental_officer' });
  });

  it('matches the term against replacement_for as well as the pool vehicle', async () => {
    const rec = makeRecordingReadPool();
    m.getReadPool.mockResolvedValue(rec.pool);

    const res = await GET(getReq('?q=SBA1234X'));
    expect(res.status).toBe(200);

    const listQuery = rec.queries[0];
    expect(listQuery).toContain('rp.vehicle LIKE @q0');
    expect(listQuery).toContain('rp.replacement_for LIKE @q0');
    // The existing fields keep matching — this widens the predicate, not replaces it.
    expect(listQuery).toContain('rp.make_model LIKE @q0');
    expect(listQuery).toContain('rp.customer LIKE @q0');
    expect(listQuery).toContain('rp.remarks LIKE @q0');
  });

  it('binds the term as a parameter rather than interpolating it into the SQL', async () => {
    const rec = makeRecordingReadPool();
    m.getReadPool.mockResolvedValue(rec.pool);

    await GET(getReq(`?q=${encodeURIComponent("x' OR 1=1--")}`));

    expect(rec.queries[0]).not.toContain('1=1');
    expect(rec.inputs).toContainEqual(['q0', "%x' OR 1=1--%"]);
  });

  it('omits the search predicate entirely when q is absent', async () => {
    const rec = makeRecordingReadPool();
    m.getReadPool.mockResolvedValue(rec.pool);

    await GET(getReq(''));

    expect(rec.queries[0]).not.toContain('LIKE');
  });
});
