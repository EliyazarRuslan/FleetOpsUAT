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
    filterEditableFields: vi.fn(),
    logPatchAudit: vi.fn(),
    changeVehicleStatus: vi.fn(),
    loadCceNormalizer: vi.fn(),
    loadSalesmanNormalizer: vi.fn(),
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
    Bit: 'Bit',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit }));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: m.filterEditableFields,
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
vi.mock('@/server/imports/nameNormalization', () => ({
  loadCceNormalizer: m.loadCceNormalizer,
  loadSalesmanNormalizer: m.loadSalesmanNormalizer,
}));

import { GET, POST } from './route';

interface CapturedRequest {
  input: ReturnType<typeof vi.fn>;
  query: ReturnType<typeof vi.fn>;
}

function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  const requests: CapturedRequest[] = [];
  const pool = {
    request: vi.fn(() => {
      const c: CapturedRequest = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rowsList[i++] || [] })),
      };
      requests.push(c);
      return c;
    }),
  };
  return { pool, requests };
}

function postReq(body: unknown) {
  return new NextRequest('http://localhost/api/fleet', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireRole.mockResolvedValue({ userId: 1, email: 'admin@x.com', role: 'super_admin' });
  m.loadCceNormalizer.mockResolvedValue((v: string | null) => v);
  m.loadSalesmanNormalizer.mockResolvedValue((v: string | null) => v);
  m.changeVehicleStatus.mockResolvedValue({ previousCode: null, newCode: 'AVAILABLE', statusId: 's1' });
});

describe('POST /api/fleet', () => {
  it('403 when role is not allowed', async () => {
    m.requireRole.mockRejectedValueOnce(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(postReq({ vehicleNo: 'SBA1234X' }));
    expect(res.status).toBe(403);
  });

  it('400 when vehicleNo is missing', async () => {
    const res = await POST(postReq({ model: 'HIACE' }));
    expect(res.status).toBe(400);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('409 when the plate already exists in fc_fleet_listing', async () => {
    const { pool } = makePool([[{ id: 'SBA1234X' }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ vehicleNo: 'sba1234x' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain('SBA1234X');
  });

  it('201 happy path — vehicles row already exists, no status cascade', async () => {
    const { pool } = makePool([
      [], // fleet listing dupe miss
      [], // fleet listing INSERT
      [{ id: 'veh_existing' }], // vehicles row exists
    ]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ vehicleNo: ' sba1234x ', model: 'HIACE' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ success: true, data: { id: 'SBA1234X' } });
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
  });

  it('201 creates the canonical vehicles row when missing and sets initial AVAILABLE status', async () => {
    const { pool, requests } = makePool([
      [], // fleet listing dupe miss
      [], // fleet listing INSERT
      [], // vehicles row missing
      [], // vehicles INSERT
    ]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ vehicleNo: 'SBA9999Z', cceCustomer: 'EFFENDY' }));
    expect(res.status).toBe(201);

    // 4th request is the vehicles INSERT — mirrors seed-vehicles-from-fleet columns.
    const insertSql = String(requests[3].query.mock.calls[0][0]);
    expect(insertSql).toContain('INSERT INTO vehicles');
    expect(insertSql).toContain('fleet_source');

    expect(m.changeVehicleStatus).toHaveBeenCalledTimes(1);
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        vehicleId: expect.stringMatching(/^c/),
        newCode: 'AVAILABLE',
        source: 'FLEET_LISTING',
        actorUserId: 1,
      }),
    );
  });

  it('201 even when changeVehicleStatus throws (best-effort cascade)', async () => {
    const { pool } = makePool([
      [], // fleet listing dupe miss
      [], // fleet listing INSERT
      [], // vehicles row missing
      [], // vehicles INSERT
    ]);
    m.getPool.mockResolvedValue(pool);
    m.changeVehicleStatus.mockRejectedValueOnce(new Error('transition engine down'));
    const res = await POST(postReq({ vehicleNo: 'SBA7777A' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});

describe('GET /api/fleet sort whitelist', () => {
  async function orderByFor(query: string): Promise<string> {
    m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'a@x.com', role: 'super_admin' });
    const { pool, requests } = makePool([[], [{ total: 0 }]]);
    m.getReadPool.mockResolvedValue(pool);
    await GET(new NextRequest(`http://localhost/api/fleet?${query}`));
    const text = requests.flatMap((r) => r.query.mock.calls.map((c) => String(c[0]))).find((t) => t.includes('ORDER BY')) ?? '';
    return text.match(/ORDER BY ([^\n]*)/)?.[1].trim() ?? '';
  }

  it('maps a whitelisted key to its column', async () => {
    expect(await orderByFor('sort=customerName&dir=desc')).toMatch(/^customer_name DESC, vehicle_no ASC/);
  });

  it.each(['constructor', 'toString', '__proto__', 'vehicle_no; DROP TABLE x'])('falls back to vehicle_no for %s', async (sort) => {
    expect(await orderByFor(`sort=${encodeURIComponent(sort)}`)).toMatch(/^vehicle_no ASC/);
  });
});
