import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ hasSchema: vi.fn(), rows: [] as Record<string, unknown>[], calls: [] as { sql: string; inputs: Record<string, unknown> }[] }));
vi.mock('./schema', () => ({ hasVehicleConditionSchema: m.hasSchema }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.rows }; },
      };
      return r;
    },
  }),
  sql: { Int: 'Int', NVarChar: () => 'NVarChar', VarChar: () => 'VarChar' },
}));

import { buildWhere, listVehicleChecks, mapCheckRow, vehicleChecksQuerySchema } from './staffList';

const ROW = {
  id: 'c1', voucher_id: 42, voucher_type: 'ccr-st-rental-commercial', section_key: 'close', role: 'CHECK_IN',
  vehicle_number: 'SNB4821K', agreement_no: 'AG-1', captured_at: new Date('2026-10-20T03:00:00Z'), inspector_name: 'Ravi',
  locked_at: new Date('2026-10-20T03:10:00Z'), sent_at: null, energy: 'FUEL', fuel_eighths: 4, odometer_km: 51412,
  b_energy: 'FUEL', b_fuel_eighths: 6, b_odometer_km: 51000, new_minor: 1, new_major: 1, pre_existing: 3, resolved: 1, total_count: 120,
};

beforeEach(() => {
  m.calls.length = 0;
  m.rows = [ROW];
  m.hasSchema.mockResolvedValue(true);
});

describe('mapCheckRow', () => {
  it('maps counts and deltas', () => {
    expect(mapCheckRow(ROW)).toEqual({
      conditionId: 'c1', voucherId: 42, voucherType: 'ccr-st-rental-commercial', sectionKey: 'close', role: 'CHECK_IN',
      plate: 'SNB4821K', agreementNo: 'AG-1', capturedAt: '2026-10-20T03:00:00.000Z', inspector: 'Ravi', locked: true,
      newMarks: { minor: 1, major: 1 }, preExisting: 3, resolved: 1, fuelShortfallEighths: 2, kmDriven: 412, sentAt: null,
    });
  });

  it('null deltas without a baseline, mixed energy or a backwards odometer', () => {
    const r = mapCheckRow({ ...ROW, b_energy: null, b_fuel_eighths: null, b_odometer_km: null, locked_at: null });
    expect([r.fuelShortfallEighths, r.kmDriven, r.locked]).toEqual([null, null, false]);
    expect(mapCheckRow({ ...ROW, b_energy: 'EV' }).fuelShortfallEighths).toBeNull();
    expect(mapCheckRow({ ...ROW, b_odometer_km: 60000 }).kmDriven).toBeNull();
  });
});

describe('buildWhere', () => {
  it('normalises the plate and escapes LIKE wildcards', () => {
    const w = buildWhere(vehicleChecksQuerySchema.parse({ plate: ' snb 48_1% ' }));
    const inputs: Record<string, unknown> = {};
    w.bind({ input: (n: string, _t: unknown, v: unknown) => { inputs[n] = v; } } as never);
    expect(w.clauses[0]).toBe("UPPER(REPLACE(c.vehicle_number, ' ', '')) LIKE @plate");
    expect(inputs.plate).toBe('%SNB48[_]1[%]%');
  });

  it('newDamage = check-ins with NEW marks; no values interpolated', () => {
    const w = buildWhere(vehicleChecksQuerySchema.parse({ newDamage: '1', role: 'CHECK_IN', agreement: "x' OR 1=1 --" }));
    const sqlText = w.clauses.join(' AND ');
    expect(sqlText).toContain("c.role = 'CHECK_IN' AND EXISTS");
    expect(sqlText).toContain("nm.status = 'NEW'");
    expect(sqlText).not.toContain('OR 1=1');
  });
});

describe('listVehicleChecks', () => {
  it('pages 50 at a time with one query, newest first', async () => {
    const page = await listVehicleChecks(vehicleChecksQuerySchema.parse({ page: '3', from: '2026-10-01', to: '2026-10-21' }));
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].inputs).toMatchObject({ offset: 100, page_size: 50, from: '2026-10-01', to: '2026-10-21' });
    expect(m.calls[0].sql).toContain('ORDER BY c.captured_at DESC');
    expect(m.calls[0].sql).toContain('COUNT(*) OVER ()');
    expect(m.calls[0].sql).toContain('c.captured_at >= CAST(@from AS DATE) AND c.captured_at < DATEADD(DAY, 1, CAST(@to AS DATE))');
    expect(page).toMatchObject({ total: 120, page: 3, pageSize: 50 });
    expect(page.rows).toHaveLength(1);
  });

  it('no WHERE without filters; total 0 on an empty page', async () => {
    m.rows = [];
    const page = await listVehicleChecks(vehicleChecksQuerySchema.parse({}));
    expect(m.calls[0].sql).not.toMatch(/\bWHERE c\./);
    expect(page.total).toBe(0);
  });

  it('empty before the schema exists', async () => {
    m.hasSchema.mockResolvedValueOnce(false);
    expect(await listVehicleChecks(vehicleChecksQuerySchema.parse({}))).toEqual({ rows: [], total: 0, page: 1, pageSize: 50 });
    expect(m.calls).toHaveLength(0);
  });
});
