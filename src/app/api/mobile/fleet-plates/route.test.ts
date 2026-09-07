import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));

import { FLEET_PLATES_CAP, GET } from './route';

function mockPool(recordset: Record<string, unknown>[]) {
  m.getReadPool.mockResolvedValue({
    request: () => ({ query: async () => ({ recordset }) }),
  });
}

function fleetRow(vehicleNo: string) {
  return {
    vehicle_no: vehicleNo,
    model: 'HIACE 3.0M',
    customer_name: 'ACME PTE LTD',
    pic_contract: 'Jane Tan',
    obu_number: ' 1002345678 ',
    fuel_type: 'Petrol Hybrid',
  };
}

function req() {
  return new NextRequest('http://localhost/api/mobile/fleet-plates');
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'srt@example.com' });
});

describe('GET /api/mobile/fleet-plates', () => {
  it('rejects unauthenticated calls', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    mockPool([]);
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  it('maps every row to a plate summary with NO person or company field — this response is persisted to disk', async () => {
    mockPool([
      fleetRow('SNX7040X'),
      {
        vehicle_no: 'FBQ7614U',
        model: '#N/A',
        customer_name: 'IDLE',
        pic_contract: null,
        obu_number: '#N/A',
        fuel_type: '   ',
      },
    ]);
    const res = await GET(req());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.plates).toEqual([
      { vehicleNumber: 'SNX7040X', vehicleModel: 'HIACE 3.0M' },
      { vehicleNumber: 'FBQ7614U', vehicleModel: null },
    ]);
    for (const plate of json.data.plates) {
      expect(Object.keys(plate).sort()).toEqual(['vehicleModel', 'vehicleNumber']);
      expect(plate).not.toHaveProperty('company');
      expect(plate).not.toHaveProperty('customerName');
      expect(plate).not.toHaveProperty('obuNumber');
      expect(plate).not.toHaveProperty('fuelType');
    }
  });

  it('reports total and truncated:false when under the cap', async () => {
    mockPool([fleetRow('SNX7040X'), fleetRow('FBQ7614U')]);
    const res = await GET(req());
    const json = await res.json();
    expect(json.data.total).toBe(2);
    expect(json.data.truncated).toBe(false);
  });

  it('flags truncated:true and warns when the row count hits the cap', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rows = Array.from({ length: FLEET_PLATES_CAP }, (_, i) => fleetRow(`PLATE${i}`));
    mockPool(rows);
    const res = await GET(req());
    const json = await res.json();
    expect(json.data.total).toBe(FLEET_PLATES_CAP);
    expect(json.data.truncated).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('returns an empty list rather than erroring when the fleet table has no matching rows', async () => {
    mockPool([]);
    const res = await GET(req());
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.plates).toEqual([]);
    expect(json.data.total).toBe(0);
    expect(json.data.truncated).toBe(false);
  });

  it('500s and logs when the pool throws', async () => {
    m.getReadPool.mockRejectedValue(new Error('pool down'));
    const res = await GET(req());
    expect(res.status).toBe(500);
  });
});
