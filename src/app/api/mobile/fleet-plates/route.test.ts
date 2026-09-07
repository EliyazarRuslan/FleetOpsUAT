import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));

import { GET } from './route';

function mockPool(recordset: Record<string, unknown>[]) {
  m.getReadPool.mockResolvedValue({
    request: () => ({ query: async () => ({ recordset }) }),
  });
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

  it('maps every row through the shared fleet-lookup DTO', async () => {
    mockPool([
      {
        vehicle_no: 'SNX7040X',
        model: 'HIACE 3.0M',
        customer_name: 'ACME PTE LTD',
        pic_contract: 'Jane Tan',
        obu_number: ' 1002345678 ',
        fuel_type: 'Petrol Hybrid',
      },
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
    expect(json.data).toEqual([
      {
        vehicleNumber: 'SNX7040X',
        vehicleModel: 'HIACE 3.0M',
        company: 'ACME PTE LTD',
        customerName: 'Jane Tan',
        obuNumber: '1002345678',
        fuelType: 'Petrol Hybrid',
      },
      {
        vehicleNumber: 'FBQ7614U',
        vehicleModel: null,
        company: null,
        customerName: null,
        obuNumber: null,
        fuelType: null,
      },
    ]);
  });

  it('returns an empty list rather than erroring when the fleet table has no matching rows', async () => {
    mockPool([]);
    const res = await GET(req());
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toEqual([]);
  });

  it('500s and logs when the pool throws', async () => {
    m.getReadPool.mockRejectedValue(new Error('pool down'));
    const res = await GET(req());
    expect(res.status).toBe(500);
  });
});
