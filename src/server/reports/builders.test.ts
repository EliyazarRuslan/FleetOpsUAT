import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportSheet } from './types';

/**
 * Builder tests against a stubbed read pool. The pool mock routes on the SQL
 * text so one fixture set drives every loader (jobs, reasoned actions, moves,
 * ledger) the way the real queries would.
 */

const fixtures = vi.hoisted(() => ({
  jobs: [] as Record<string, unknown>[],
  actions: [] as Record<string, unknown>[],
  moves: [] as Record<string, unknown>[],
  incentives: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/db', () => {
  const makeRequest = () => {
    const ctx = {
      input: vi.fn(() => ctx),
      query: vi.fn(async (text: string) => {
        if (text.includes('fc_detailing_job_actions')) return { recordset: fixtures.actions };
        if (text.includes('fc_detailing_job_moves')) return { recordset: fixtures.moves };
        if (text.includes('fc_incentives')) return { recordset: fixtures.incentives };
        if (text.includes('fc_detailing_jobs')) return { recordset: fixtures.jobs };
        return { recordset: [] };
      }),
    };
    return ctx;
  };
  return {
    getReadPool: vi.fn(async () => ({ request: vi.fn(makeRequest) })),
    getPool: vi.fn(async () => ({ request: vi.fn(makeRequest) })),
    sql: { VarChar: (n: number) => `VarChar(${n})`, NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int', Date: 'Date' },
  };
});

const { REPORTS, getReport } = await import('./index');

const RANGE = { from: '2026-07-01', to: '2026-08-31' };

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
  fixtures.jobs = [
    {
      id: 'J1', job_date: '2026-07-01', time_slot: '0930', status: 'COMPLETED', company: 'ACME',
      vehicle_number: 'SBA1A', pick_up_by: 'Ken Ng', completed_by: 'Ken Ng',
      created_at: new Date('2026-07-01T01:00:00Z'), updated_at: new Date('2026-07-01T05:00:00Z'),
      workshop_scopes: JSON.stringify([{ workshop: 'Vicom', scope: 'Servicing' }]),
    },
    {
      id: 'J2', job_date: '2026-07-01', time_slot: '0930', status: 'PENDING', company: 'ACME',
      vehicle_number: 'SBA2B', pick_up_by: 'Ben Chua',
      created_at: new Date('2026-07-01T02:00:00Z'), updated_at: new Date('2026-07-01T02:30:00Z'),
      workshop_scopes: JSON.stringify([
        { workshop: 'HQ', scope: 'Detailing', ccr: 'Ben Chua', failures: [{ ccr: 'Ben Chua', at: '2026-07-01T03:00:00Z', reason: 'Accident' }] },
      ]),
    },
    {
      id: 'J3', job_date: '2026-08-02', time_slot: '1330', status: 'COMPLETED', company: 'Globex',
      vehicle_number: 'SBA3C', pick_up_by: 'Ken Ng', completed_by: 'Ken Ng',
      created_at: new Date('2026-08-02T00:00:00Z'), updated_at: new Date('2026-08-02T10:00:00Z'),
      workshop_scopes: JSON.stringify([{ workshop: 'Vicom', scope: 'Servicing' }]),
    },
  ];
  fixtures.actions = [
    { job_id: 'J3', reason: 'Customer not around', detail: null, actor_name: 'CCE Lim', created_at: new Date('2026-08-02T04:00:00Z') },
  ];
  fixtures.moves = [];
  fixtures.incentives = [];
});

describe('total-jobs-completed', () => {
  it('counts COMPLETED jobs and splits them by month of job_date', async () => {
    const sheets = await build('total-jobs-completed');

    expect(sheet(sheets, 'Summary').rows[0]).toMatchObject({ metric: 'Total jobs completed', value: 2 });
    expect(sheet(sheets, 'By Month').rows).toEqual([
      { month: 'Jul 2026', value: 1 },
      { month: 'Aug 2026', value: 1 },
    ]);
    expect(sheet(sheets, 'Completed Jobs').rows).toHaveLength(2);
  });

  it('reports zero when nothing completed', async () => {
    fixtures.jobs = fixtures.jobs.map((job) => ({ ...job, status: 'PENDING' }));
    const sheets = await build('total-jobs-completed');
    expect(sheet(sheets, 'Summary').rows[0]).toMatchObject({ value: 0 });
  });
});

describe('failure-reasons', () => {
  it('merges per-visit failures with reasoned MARKED_FAILED actions', async () => {
    const sheets = await build('failure-reasons');
    const rows = sheet(sheets, 'By Reason').rows as Array<Record<string, unknown>>;

    expect(rows.map((row) => row.reason).sort()).toEqual(['Accident', 'Customer not around']);
    for (const row of rows) expect(row).toMatchObject({ count: 1, share: 50, jobs: 1 });
    expect(sheet(sheets, 'Failure Entries').rows).toHaveLength(2);
  });

  it('labels failures recorded before the reason field was mandatory', async () => {
    fixtures.actions = [];
    fixtures.jobs = [
      {
        ...fixtures.jobs[1],
        workshop_scopes: JSON.stringify([{ workshop: 'HQ', scope: 'Detailing', failures: [{ at: '2026-07-01T03:00:00Z' }] }]),
      },
    ];
    const sheets = await build('failure-reasons');
    expect(sheet(sheets, 'By Reason').rows[0]).toMatchObject({ reason: '(no reason recorded)', count: 1 });
  });
});

describe('time-slot-utilisation', () => {
  it('measures each timed slot against the planner capacity', async () => {
    const sheets = await build('time-slot-utilisation');
    const rows = sheet(sheets, 'By Slot').rows as Array<Record<string, unknown>>;

    // 09:30 holds 9 — two jobs on one active day is 22.2% of capacity.
    expect(rows.find((row) => row.slotLabel === '09:30')).toMatchObject({
      capacity: 9, jobs: 2, activeDays: 1, avgPerDay: 2, avgUtilisation: 22.2, daysOverCapacity: 0,
    });
    // 13:30 holds 7.
    expect(rows.find((row) => row.slotLabel === '13:30')).toMatchObject({
      capacity: 7, jobs: 1, activeDays: 1, avgPerDay: 1, avgUtilisation: 14.3,
    });
  });

  it('marks uncapped lanes instead of inventing a capacity', async () => {
    fixtures.jobs = [{ ...fixtures.jobs[0], time_slot: 'WAITLIST' }];
    const sheets = await build('time-slot-utilisation');
    expect(sheet(sheets, 'By Slot').rows[0]).toMatchObject({
      slotLabel: 'Wait List', capacity: 'Uncapped lane', avgUtilisation: 'Uncapped lane',
    });
  });
});

describe('jobs-by-driver', () => {
  it('credits the pick-up driver and falls back to the dispatched CCR', async () => {
    fixtures.jobs = [
      ...fixtures.jobs,
      {
        id: 'J4', job_date: '2026-07-03', time_slot: '1130', status: 'PENDING', company: 'ACME',
        vehicle_number: 'SBA4D', pick_up_by: '', created_at: new Date('2026-07-03T01:00:00Z'),
        workshop_scopes: JSON.stringify([{ workshop: 'HQ', scope: 'Detailing', ccr: 'Suhaimi' }]),
      },
    ];
    const sheets = await build('jobs-by-driver');
    expect(sheet(sheets, 'By Driver').rows).toEqual([
      { driver: 'Ken Ng', jobs: 2 },
      { driver: 'Ben Chua', jobs: 1 },
      { driver: 'Suhaimi', jobs: 1 },
    ]);
  });

  it('buckets jobs with no driver at all under (unassigned)', async () => {
    fixtures.jobs = [{ ...fixtures.jobs[0], pick_up_by: '', completed_by: '' }];
    const sheets = await build('jobs-by-driver');
    expect(sheet(sheets, 'By Driver').rows).toEqual([{ driver: '(unassigned)', jobs: 1 }]);
  });
});

/**
 * A viz names sheets and column keys by string, so a renamed sheet or a typo'd
 * column key would silently produce an empty chart in the browser. Building
 * every report against the fixtures and resolving each reference turns that
 * into a failing test here instead.
 */
describe('viz references resolve against the sheets the builders emit', () => {
  it.each(REPORTS.map((report) => [report.key] as const))('%s', async (key) => {
    const report = getReport(key);
    if (!report?.viz) throw new Error(`No viz on ${key}`);
    const { sheets } = await report.build(RANGE);

    const byName = new Map(sheets.map((s) => [s.name, new Set(s.columns.map((c) => c.key))]));
    const resolve = (name: string, where: string): Set<string> => {
      const columns = byName.get(name);
      if (!columns) {
        throw new Error(`${key}: ${where} names sheet "${name}"; built sheets are ${[...byName.keys()].join(', ')}`);
      }
      return columns;
    };

    for (const kpi of report.viz.kpis ?? []) {
      const columns = resolve(kpi.sheet, `kpi "${kpi.label}"`);
      if (kpi.column) {
        expect(columns.has(kpi.column), `${key}: kpi "${kpi.label}" reads missing column "${kpi.column}"`).toBe(true);
      }
    }

    for (const chart of report.viz.charts) {
      const columns = resolve(chart.sheet, `chart "${chart.title}"`);
      expect(columns.has(chart.x), `${key}: chart "${chart.title}" x "${chart.x}" not in ${chart.sheet}`).toBe(true);
      for (const y of Array.isArray(chart.y) ? chart.y : [chart.y]) {
        expect(columns.has(y), `${key}: chart "${chart.title}" y "${y}" not in ${chart.sheet}`).toBe(true);
      }
    }

    resolve(report.viz.tableSheet ?? '', 'tableSheet');
  });
});
