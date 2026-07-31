import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { ReportSheet } from './types';

/**
 * The two chain reports over a stubbed read pool. What is worth pinning is the
 * rollup arithmetic — days on cover counted in Singapore calendar days, hops
 * grouped per contract vehicle, the open hop identified as the current cover —
 * and that a sparse legacy row is labelled rather than blanked.
 */

const m = vi.hoisted(() => ({ hops: [] as Record<string, unknown>[] }));

vi.mock('@/lib/db', () => {
  const makeRequest = () => {
    const ctx = {
      input: vi.fn(() => ctx),
      query: vi.fn(async (text: string) =>
        (text.includes('fc_replacement_events') ? { recordset: m.hops } : { recordset: [] })),
    };
    return ctx;
  };
  return {
    getReadPool: vi.fn(async () => ({ request: vi.fn(makeRequest) })),
    getPool: vi.fn(async () => ({ request: vi.fn(makeRequest) })),
    sql: { VarChar: (n: number) => `VarChar(${n})`, NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int', Date: 'Date', DateTime2: 'DateTime2' },
  };
});

const { getReport } = await import('./index');

const RANGE = { from: '2026-07-01', to: '2026-07-31' };
const NOW = new Date('2026-07-30T02:00:00.000Z');

function hop(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    root_vehicle: 'SGA1111A',
    covering_vehicle: 'SGB2222B',
    replaced_vehicle: null,
    reason: 'Breakdown',
    source: 'POOL',
    breakdown_case_id: 'BD-0007',
    assigned_at: new Date('2026-07-01T01:00:00.000Z'),
    assigned_by: 'CCE Lim',
    released_at: new Date('2026-07-11T01:00:00.000Z'),
    released_by: 'CCE Tan',
    released_status: 'Workshop',
    ...over,
  };
}

function sheet(sheets: ReportSheet[], name: string): ReportSheet {
  const found = sheets.find((s) => s.name === name);
  if (!found) throw new Error(`No sheet named ${name} in ${sheets.map((s) => s.name).join(', ')}`);
  return found;
}

async function build(key: string): Promise<ReportSheet[]> {
  const report = getReport(key);
  if (!report) throw new Error(`No report ${key}`);
  return (await report.build(RANGE)).sheets;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // One root, two hops: B covers it for ten days, then C takes over and is
  // still on it. Plus a second root with a single closed hop.
  m.hops = [
    hop(),
    hop({ id: 2, covering_vehicle: 'SGC3333C', replaced_vehicle: 'SGB2222B', reason: 'Cover broke down', assigned_at: new Date('2026-07-11T01:00:00.000Z'), released_at: null, released_by: null, released_status: null }),
    hop({ id: 3, root_vehicle: 'SGD4444D', covering_vehicle: 'SGE5555E', reason: 'Accident', assigned_at: new Date('2026-07-05T01:00:00.000Z'), released_at: new Date('2026-07-08T01:00:00.000Z') }),
  ];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('replacement-chains-by-vehicle', () => {
  it('rolls hops up per contract vehicle, longest time on cover first', async () => {
    const rows = sheet(await build('replacement-chains-by-vehicle'), 'By Root Vehicle').rows;

    expect(rows[0]).toMatchObject({
      rootVehicle: 'SGA1111A',
      hops: 2,
      // 1 → 11 Jul is ten days, and the open hop runs 11 → 30 Jul.
      daysCovered: 29,
      avgDaysPerHop: 14.5,
      currentCover: 'SGC3333C',
      coversUsed: 2,
      firstHop: '01/07/2026',
      lastHop: '11/07/2026',
      reasons: 'Breakdown · Cover broke down',
    });
    expect(rows[1]).toMatchObject({ rootVehicle: 'SGD4444D', hops: 1, daysCovered: 3 });
  });

  it('says so when a chain has closed and the vehicle is back on its own plate', async () => {
    const rows = sheet(await build('replacement-chains-by-vehicle'), 'By Root Vehicle').rows;
    expect(rows[1]).toMatchObject({ currentCover: '(none — chain closed)' });
  });

  it('summarises the range without pricing anything', async () => {
    const sheets = await build('replacement-chains-by-vehicle');
    expect(sheet(sheets, 'Summary').rows).toEqual([
      { metric: 'Contract vehicles covered', value: 2 },
      { metric: 'Hops in range', value: 3 },
      { metric: 'Chains still open', value: 1 },
      { metric: 'Total days on cover', value: 32 },
      { metric: 'Avg days on cover per vehicle', value: 16 },
      { metric: 'Longest chain (hops)', value: 2 },
    ]);
    expect(sheet(sheets, 'By Root Vehicle').note).toContain('carry no cost figure');
  });

  it('reports an empty range rather than dividing by zero', async () => {
    m.hops = [];
    const sheets = await build('replacement-chains-by-vehicle');
    expect(sheet(sheets, 'By Root Vehicle').rows).toEqual([]);
    expect(sheet(sheets, 'Summary').rows).toContainEqual({ metric: 'Avg days on cover per vehicle', value: 0 });
  });
});

describe('replacement-hops', () => {
  it('lists one row per hop with its duration and state', async () => {
    const rows = sheet(await build('replacement-hops'), 'Hops').rows;

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      rootVehicle: 'SGA1111A',
      coveringVehicle: 'SGB2222B',
      reason: 'Breakdown',
      breakdownCase: 'BD-0007',
      days: 10,
      state: 'Released',
      releasedStatus: 'Workshop',
    });
    expect(rows[1]).toMatchObject({
      coveringVehicle: 'SGC3333C', replacedVehicle: 'SGB2222B', days: 19, state: 'Active', releasedAt: '',
    });
  });

  it('labels the columns old rows never filled in', async () => {
    m.hops = [hop({ reason: null, breakdown_case_id: null, source: null, assigned_by: null })];
    const rows = sheet(await build('replacement-hops'), 'Hops').rows;
    expect(rows[0]).toMatchObject({
      reason: '(not recorded)',
      breakdownCase: '(not recorded)',
      replacedVehicle: '(not recorded)',
      source: '(not recorded)',
      assignedBy: '(not recorded)',
    });
  });

  it('groups hops by reason, busiest first', async () => {
    const rows = sheet(await build('replacement-hops'), 'By Reason').rows;
    expect(rows).toEqual([
      { reason: 'Accident', hops: 1, days: 3, avgDays: 3, vehicles: 1 },
      { reason: 'Breakdown', hops: 1, days: 10, avgDays: 10, vehicles: 1 },
      { reason: 'Cover broke down', hops: 1, days: 19, avgDays: 19, vehicles: 1 },
    ]);
  });

  it('leads the summary with the active-hop count the dashboard KPI reads', async () => {
    const rows = sheet(await build('replacement-hops'), 'Summary').rows;
    expect(rows[0]).toEqual({ metric: 'Hops still active', value: 1 });
    expect(rows).toContainEqual({ metric: 'Total days on cover', value: 32 });
  });
});
