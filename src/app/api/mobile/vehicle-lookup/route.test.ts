import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { NVarChar: () => 'NVarChar' },
}));

import { GET } from './route';

function mockPool(recordset: Record<string, unknown>[]) {
  const captured: { inputs: Record<string, unknown> } = { inputs: {} };
  m.getReadPool.mockResolvedValue({
    request: () => {
      const c = {
        input: (name: string, _t: unknown, value: unknown) => {
          captured.inputs[name] = value;
          return c;
        },
        query: async () => ({ recordset }),
      };
      return c;
    },
  });
  return captured;
}

function req(query: string) {
  return new NextRequest(`http://localhost/api/mobile/vehicle-lookup${query}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'srt@example.com' });
});

describe('GET /api/mobile/vehicle-lookup', () => {
  it('rejects unauthenticated calls', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    const res = await GET(req('?plate=SNX7040X'));
    expect(res.status).toBe(401);
  });

  it('400 without a plate', async () => {
    const res = await GET(req(''));
    expect(res.status).toBe(400);
  });

  it('returns the fleet snapshot for a known plate, uppercased', async () => {
    const captured = mockPool([
      {
        vehicle_no: 'SNX7040X',
        model: 'HIACE 3.0M',
        customer_name: 'ACME PTE LTD',
        pic_contract: 'Jane Tan',
        obu_number: ' 1002345678 ',
        fuel_type: 'Petrol Hybrid',
      },
    ]);
    const res = await GET(req('?plate=snx7040x'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(captured.inputs.p).toBe('SNX7040X');
    expect(json.data).toEqual({
      vehicleNumber: 'SNX7040X',
      vehicleModel: 'HIACE 3.0M',
      company: 'ACME PTE LTD',
      customerName: 'Jane Tan',
      obuNumber: '1002345678',
      fuelType: 'Petrol Hybrid',
    });
  });

  it('nulls an IDLE company and legacy #N/A cells', async () => {
    mockPool([
      {
        vehicle_no: 'SNX7040X',
        model: '#N/A',
        customer_name: 'IDLE',
        pic_contract: null,
        obu_number: '#N/A',
        fuel_type: '   ',
      },
    ]);
    const res = await GET(req('?plate=SNX7040X'));
    const json = await res.json();
    expect(json.data).toEqual({
      vehicleNumber: 'SNX7040X',
      vehicleModel: null,
      company: null,
      customerName: null,
      obuNumber: null,
      fuelType: null,
    });
  });

  it('returns data null for an unknown plate', async () => {
    mockPool([]);
    const res = await GET(req('?plate=ZZZ9999Z'));
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toBeNull();
  });
});
