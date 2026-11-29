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

/** Each query answers with the next recordset: the fleet listing first, then
 *  the Replacement Pool / Vehicle Availability fallback. */
function mockPool(...recordsets: Record<string, unknown>[][]) {
  const captured: { inputs: Record<string, unknown>; queries: string[] } = { inputs: {}, queries: [] };
  let call = 0;
  m.getReadPool.mockResolvedValue({
    request: () => {
      const c = {
        input: (name: string, _t: unknown, value: unknown) => {
          captured.inputs[name] = value;
          return c;
        },
        query: async (text: string) => {
          captured.queries.push(text);
          return { recordset: recordsets[call++] ?? [] };
        },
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
        workshop: 'PML BMW Service Centre - Free SVC',
        cce_customer: 'Effendy-YJ',
        accident_to: 'Esteem',
        towing_vendor: 'PML',
        tow_phone: '6377 0085',
        key_press_remote: null,
        key_press_manual: null,
        dps_fmp: null,
        next_servicing_mileage: null,
        obu_install_by: null,
        vep_install: null,
        no_repl_clause: null,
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
      info: {
        cceCustomer: 'Effendy-YJ',
        company: 'ACME PTE LTD',
        workshop: 'PML BMW Service Centre - Free SVC',
        accidentTo: 'Esteem',
        towingVendor: 'PML',
        towPhone: '6377 0085',
        keyPressRemote: null,
        keyPressManual: null,
        dpsFmp: null,
        nextServicingMileage: null,
        obuInstallBy: null,
        vepInstall: null,
        noReplClause: null,
      },
    });
    expect(captured.queries).toHaveLength(1);
    for (const col of ['accident_to', 'towing_vendor', 'tow_phone', 'key_press_remote', 'no_repl_clause']) {
      expect(captured.queries[0]).toContain(col);
    }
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
        workshop: '#N/A',
      },
    ]);
    const res = await GET(req('?plate=SNX7040X'));
    const json = await res.json();
    expect(json.data).toMatchObject({
      vehicleNumber: 'SNX7040X',
      vehicleModel: null,
      company: null,
      customerName: null,
      obuNumber: null,
      fuelType: null,
    });
    expect(json.data.info).toMatchObject({ company: null, workshop: null, towPhone: null });
  });

  it('falls back to the Replacement Pool / Vehicle Availability model for a plate the fleet listing lacks', async () => {
    const captured = mockPool([], [{ plate: 'SKR5600K', make_model: 'BMW 330I' }]);
    const res = await GET(req('?plate=skr5600k'));
    const json = await res.json();
    expect(json.data).toEqual({
      vehicleNumber: 'SKR5600K',
      vehicleModel: 'BMW 330I',
      company: null,
      customerName: null,
      obuNumber: null,
      fuelType: null,
      info: null,
    });
    expect(captured.queries[1]).toContain('fc_replacement_pool');
    expect(captured.queries[1]).toContain('fc_vehicle_availability');
    expect(captured.queries[1]).toMatch(/ORDER BY rank_order/);
  });

  it('returns data null for an unknown plate', async () => {
    mockPool([], []);
    const res = await GET(req('?plate=ZZZ9999Z'));
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toBeNull();
  });
});
