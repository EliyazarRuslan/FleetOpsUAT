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
    canonicalAvailabilityStatus: vi.fn((v: string) => v),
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
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit }));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: vi.fn(async (_r: unknown, _m: unknown, fields: Record<string, string>) => ({ allowed: fields, denied: [] })),
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
vi.mock('@/lib/availabilityStatus', () => ({
  canonicalAvailabilityStatus: m.canonicalAvailabilityStatus,
}));
// Access Control v2 helpers gate the same way requireRole did (AuthError
// 401/403), so the existing scenarios drive them through the same mock.
vi.mock('@/server/accessControl', () => ({
  requireModuleView: (req: unknown) => m.requireRole(req, []),
  requireModuleCreate: (req: unknown) => m.requireRole(req, []),
  requireModuleAction: (req: unknown) => m.requireRole(req, []),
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
  return new NextRequest('http://localhost/api/vehicle-availability', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireRole.mockResolvedValue({ userId: 1, email: 'ops@x.com', role: 'customer_service' });
});

describe('POST /api/vehicle-availability', () => {
  it('403 when role is not allowed', async () => {
    m.requireRole.mockRejectedValueOnce(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(postReq({ vehicleNo: 'SBA1234X' }));
    expect(res.status).toBe(403);
  });

  it('400 when vehicleNo is missing', async () => {
    const res = await POST(postReq({ makeModel: 'HIACE' }));
    expect(res.status).toBe(400);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('400 when sourceTab is invalid', async () => {
    const res = await POST(postReq({ vehicleNo: 'SBA1234X', sourceTab: 'NOPE' }));
    expect(res.status).toBe(400);
  });

  it('409 when the plate is already in the availability register', async () => {
    m.getPool.mockResolvedValue(makePool([[{ id: 7 }]]));
    const res = await POST(postReq({ vehicleNo: 'sba1234x' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain('Vehicle Availability');
  });

  it('409 when the plate is in the Replacement Pool', async () => {
    m.getPool.mockResolvedValue(makePool([[], [{ id: 'rp_1' }]]));
    const res = await POST(postReq({ vehicleNo: 'SBA1234X' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain('Replacement Pool');
  });

  it('201 happy path — defaults sourceTab to AVAILABLE and returns the new id', async () => {
    m.getPool.mockResolvedValue(makePool([[], [], [{ id: 42 }]]));
    const res = await POST(postReq({ vehicleNo: ' sba1234x ', makeModel: 'HIACE', mileage: '12,000' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ success: true, data: { id: 42 } });
  });

  it('binds an optional category into the INSERT', async () => {
    const rec = makeRecordingReadPool();
    m.getPool.mockResolvedValue(rec.pool);
    const res = await POST(postReq({ vehicleNo: 'SBA1234X', sourceTab: 'LOUST', category: 'Band B' }));
    expect(res.status).toBe(201);
    expect(rec.inputs).toContainEqual(['category', 'Band B']);
    expect(rec.queries.find((q) => q.includes('INSERT INTO fc_vehicle_availability'))).toContain('category');
  });

  it('defaults status to Pending Close Rental when created straight into CLOSE_RENTAL', async () => {
    const rec = makeRecordingReadPool();
    m.getPool.mockResolvedValue(rec.pool);
    const res = await POST(postReq({ vehicleNo: 'SBA1234X', sourceTab: 'CLOSE_RENTAL' }));
    expect(res.status).toBe(201);
    expect(rec.inputs).toContainEqual(['status', 'Pending Close Rental']);
  });
});

describe('GET /api/vehicle-availability — search predicate', () => {
  function getReq(query: string) {
    return new NextRequest(`http://localhost/api/vehicle-availability${query}`);
  }

  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'ops@x.com', role: 'customer_service' });
  });

  // replacement_info holds "Replacement for <plate>", so a plate typed into the
  // single search box finds the register row covering that vehicle.
  it.each(['close-rental', 'available', 'loust', 'long-term'])(
    'matches the term against replacement_info on the %s tab',
    async (tab) => {
      const rec = makeRecordingReadPool();
      m.getReadPool.mockResolvedValue(rec.pool);

      const res = await GET(getReq(`?tab=${tab}&q=SBA1234X`));
      expect(res.status).toBe(200);

      const listQuery = rec.queries[0];
      expect(listQuery).toContain('va.vehicle_no LIKE @q0');
      expect(listQuery).toContain('va.replacement_info LIKE @q0');
      expect(listQuery).toContain('va.make_model LIKE @q0');
      expect(listQuery).toContain('va.customer LIKE @q0');
      expect(listQuery).toContain('va.company LIKE @q0');
    },
  );

  it('binds the term as a parameter rather than interpolating it into the SQL', async () => {
    const rec = makeRecordingReadPool();
    m.getReadPool.mockResolvedValue(rec.pool);

    await GET(getReq(`?tab=available&q=${encodeURIComponent("x' OR 1=1--")}`));

    expect(rec.queries[0]).not.toContain('1=1');
    expect(rec.inputs).toContainEqual(['q0', "%x' OR 1=1--%"]);
  });

  it('omits the search predicate entirely when q is absent', async () => {
    const rec = makeRecordingReadPool();
    m.getReadPool.mockResolvedValue(rec.pool);

    await GET(getReq('?tab=available'));

    expect(rec.queries[0]).not.toContain('LIKE');
  });
});
