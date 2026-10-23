import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ hasSchema: vi.fn(), rows: [] as unknown[], calls: [] as { sql: string; inputs: Record<string, unknown> }[], getReadPool: vi.fn() }));
vi.mock('./schema', () => ({ hasAccidentManagementSchema: m.hasSchema }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, sql: { NVarChar: () => 'NVarChar' } }));

import { toVehicleAccidentSummary, vehicleAccidentSummary } from './vehicleSummary';

beforeEach(() => {
  m.calls.length = 0;
  m.getReadPool.mockResolvedValue({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.rows }; },
      };
      return r;
    },
  });
  m.hasSchema.mockResolvedValue(true);
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('vehicleAccidentSummary', () => {
  it('null without a read while the flag is off', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect(await vehicleAccidentSummary('SBA1A')).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('null when the schema is missing', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await vehicleAccidentSummary('SBA1A')).toBeNull();
    expect(m.calls).toHaveLength(0);
  });

  it('one query on the normalised plate; incident cases only, costs not deleted', async () => {
    m.rows = [{ incidents_all: 3, incidents_12m: 2, legacy_cases: 5, downtime_days: 41, worst: 2, repair_cost: '1234.5' }];
    expect(await vehicleAccidentSummary(' sba 1a ')).toEqual({
      incidents12m: 2, incidentsAll: 3, legacyCases: 5, downtimeDays: 41, repairCost: 1234.5, worstSeverity: 'MAJOR',
    });
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].inputs.plate).toBe('SBA1A');
    expect(m.calls[0].sql).toContain('incident_no IS NOT NULL');
    expect(m.calls[0].sql).toContain('k.deleted_at IS NULL');
    expect(m.calls[0].sql).toContain("status IN ('TOWED', 'IN_WORKSHOP', 'UNDER_REPAIR', 'QC') THEN GETDATE()");
  });

  it('a case that ended before it started never subtracts from the total', async () => {
    m.rows = [{ incidents_all: 1, incidents_12m: 1, legacy_cases: 0, downtime_days: 3, worst: 1, repair_cost: null }];
    await vehicleAccidentSummary('SBA1A');
    expect(m.calls[0].sql).toContain('ended_at >= started_at');
  });
});

describe('toVehicleAccidentSummary', () => {
  it('zeros for a vehicle with no cases', () => {
    expect(toVehicleAccidentSummary(undefined)).toEqual({
      incidents12m: 0, incidentsAll: 0, legacyCases: 0, downtimeDays: 0, repairCost: 0, worstSeverity: null,
    });
  });

  it('MINOR worst; never negative downtime', () => {
    expect(toVehicleAccidentSummary({ incidents_all: 1, incidents_12m: 1, legacy_cases: 0, downtime_days: -1, worst: 1, repair_cost: null }))
      .toMatchObject({ downtimeDays: 0, worstSeverity: 'MINOR' });
  });
});
