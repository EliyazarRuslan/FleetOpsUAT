import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ query: vi.fn(), pool: vi.fn() }));
vi.mock('@/lib/db', () => {
  class Transaction {}
  class Request {
    input() {
      return this;
    }
    query = mocks.query;
  }
  return {
    getReadPool: mocks.pool,
    sql: {
      Request,
      Transaction,
      NVarChar: () => undefined,
      VarChar: () => undefined,
    },
  };
});
import { selectMaintenance } from './queries';
import { readState, listMaintenance, emptyPlan } from './repository';
const vehicle = {
  id: 'a',
  vehicleNumber: 'SBA1A',
  model: 'Van',
  cceOwner: 'CCE',
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.pool.mockResolvedValue({});
  mocks.query.mockResolvedValue({ recordsets: [[vehicle], [], [], [], []] });
});
describe('maintenance projections', () => {
  it('shows four unconfigured plans without creating records', async () => {
    const result = await readState({} as never);
    expect(result.vehicles[0].plans).toHaveLength(4);
    expect(result.vehicles[0].plans.every((p) => p.revision === 0 && p.intervalKm === null)).toBe(
      true
    );
    expect(mocks.query).toHaveBeenCalledOnce();
  });
  it('preserves imported thresholds and overrides only saved categories', async () => {
    const tyrePlan = {
      ...emptyPlan('TYRES'),
      intervalKm: 5000,
      lastKm: 1000,
      nextKm: 6000,
    };
    mocks.query.mockResolvedValue({
      recordsets: [
        [vehicle],
        [
          {
            vehicleId: 'a',
            category: 'TYRES',
            revision: 2,
            planJson: JSON.stringify(tyrePlan),
          },
        ],
        [
          {
            vehicleId: 'a',
            intervalMonths: 6,
            intervalKm: 10000,
            lastDate: '2026-01-01',
            lastKm: 1000,
            nextDate: '2026-09-01',
            nextKm: 13000,
          },
        ],
        [],
        [],
      ],
    });
    const result = await readState({} as never, null, '', '2026-09-10');
    expect(result.vehicles[0].plans[0]).toMatchObject({
      revision: 0,
      nextDate: '2026-09-01',
      nextKm: 13000,
      source: 'Imported servicing',
      assessment: { status: 'OVERDUE' },
    });
    expect(result.vehicles[0].plans[1]).toMatchObject({
      revision: 2,
      nextKm: 6000,
    });
  });
  it('uses the first ordered reading and never substitutes another vehicle mileage', async () => {
    mocks.query.mockResolvedValue({
      recordsets: [
        [vehicle, { ...vehicle, id: 'b', vehicleNumber: 'SBB2B' }],
        [],
        [],
        [
          {
            vehicleId: 'a',
            date: '2026-09-09',
            km: 200,
            source: 'CCE mileage entry',
          },
          {
            vehicleId: 'a',
            date: '2026-08-01',
            km: 100,
            source: 'Imported servicing',
          },
        ],
        [],
      ],
    });
    const result = await readState({} as never);
    expect(result.vehicles[0].mileage).toMatchObject({
      km: 200,
      date: '2026-09-09',
    });
    expect(result.vehicles[1].mileage).toBeNull();
  });
  it('matches category and status on the same plan', async () => {
    mocks.query.mockResolvedValue({
      recordsets: [
        [vehicle],
        [],
        [
          {
            vehicleId: 'a',
            intervalMonths: null,
            intervalKm: null,
            lastDate: null,
            lastKm: null,
            nextDate: '2020-01-01',
            nextKm: null,
          },
        ],
        [],
        [],
      ],
    });
    const result = await listMaintenance({
      q: '',
      category: 'TYRES',
      status: 'OVERDUE',
      page: 1,
    });
    expect(result.data).toEqual([]);
    expect(result.meta.total).toBe(0);
  });
});

it('limits imported routine plans to explicitly recognized servicing types', () => {
  const fallback = selectMaintenance.slice(
    selectMaintenance.indexOf('CROSS APPLY'),
    selectMaintenance.indexOf('SELECT readings')
  );
  expect(fallback).toMatch(
    /WHERE s\.vehicle_id=v\.id\s+AND UPPER\(LTRIM\(RTRIM\(s\.servicing_type\)\)\) IN \('SERVICING','ROUTINE SERVICING','ROUTINE_SERVICING'\)/
  );
  expect(fallback).not.toContain('ELSE 1');
});

it('excludes rental identifier collisions against all vehicles, including those outside the search', () => {
  const rental = selectMaintenance.slice(
    selectMaintenance.indexOf("'Rental movement'"),
    selectMaintenance.indexOf("'Finalized inspection'")
  );
  expect(rental).toContain('WHERE NOT EXISTS');
  expect(rental).toContain('FROM vehicles other WHERE other.id<>v.id');
  expect(rental).toContain('r.asset_id=other.id OR r.asset_id=other.vehicle_number');
  expect(rental).toContain('r.asset_id=other.external_id');
});
it('excludes inspections whose registration and asset point to different vehicles', () => {
  const inspection = selectMaintenance.slice(
    selectMaintenance.indexOf("'Finalized inspection'"),
    selectMaintenance.indexOf("'Workshop check-in'")
  );
  expect(inspection).toContain('AND NOT EXISTS');
  expect(inspection).toContain('FROM vehicles other WHERE other.id<>v.id');
  expect(inspection).toContain('i.vehicle_regno=other.vehicle_number');
  expect(inspection).toContain('i.vehicle_assetnum=other.external_id');
});

it('uses a legacy servicing snapshot and dated mileage with its source label', async () => {
  mocks.query.mockResolvedValue({
    recordsets: [
      [vehicle],
      [],
      [
        {
          vehicleId: 'a',
          intervalMonths: 6,
          intervalKm: 10000,
          lastDate: '2026-01-01',
          lastKm: 30000,
          nextDate: '2026-07-01',
          nextKm: 40000,
          source: 'Imported fleet servicing',
        },
      ],
      [{ vehicleId: 'a', km: 30000, date: '2026-01-01', source: 'Imported fleet servicing' }],
      [],
    ],
  });
  const result = await readState({} as never, null, '', '2026-09-10');
  expect(result.vehicles[0].plans[0]).toMatchObject({
    source: 'Imported fleet servicing',
    nextKm: 40000,
    assessment: { status: 'OVERDUE' },
  });
  expect(result.vehicles[0].mileage).toEqual({
    km: 30000,
    date: '2026-01-01',
    source: 'Imported fleet servicing',
  });
});
it('uses the whole legacy snapshot only when typed routine servicing is absent', () => {
  expect(selectMaintenance).toContain('FROM @legacy legacy WHERE NOT EXISTS');
  expect(selectMaintenance).toContain('typed.vehicle_id=legacy.vehicleId');
  expect(selectMaintenance).toContain('SELECT COUNT(*) FROM fc_fleet_listing other');
  expect(selectMaintenance).toContain('SELECT COUNT(*) FROM vehicles other');
  expect(selectMaintenance).toContain('legacy.lastKm,legacy.lastDate');
  expect(selectMaintenance).not.toContain('COALESCE(s.interval');
});
