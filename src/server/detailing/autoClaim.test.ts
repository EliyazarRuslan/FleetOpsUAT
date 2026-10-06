import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  accrueIncentiveForJob: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/db', () => {
  const type = (name: string) => () => name;
  return {
    getPool: m.getPool,
    sql: { NVarChar: type('nvarchar'), VarChar: type('varchar'), Decimal: type('decimal'), Int: 'int', MAX: 'max' },
  };
});
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: m.accrueIncentiveForJob }));

import { autoClaimScopeVisit, __resetAutoClaimSchemaCache } from './autoClaim';

type Call = { query: string; inputs: Record<string, unknown> };

/** Minimal mssql-shaped pool: routes each query text to a recordset and records calls. */
function makePool(route: (q: string, inputs: Record<string, unknown>) => unknown[]) {
  const calls: Call[] = [];
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _type: unknown, value?: unknown) {
          inputs[name] = value === undefined ? _type : value;
          return req;
        },
        query: async (q: string) => {
          calls.push({ query: q, inputs });
          return { recordset: route(q, inputs), rowsAffected: [1] };
        },
      };
      return req;
    },
  };
  return { pool, calls };
}

const ARGS = { jobId: 'J1', mobileUserId: 'U1', email: 'c@gb.com', fullName: null, visitSeq: 2 };

const isRealGuard = (q: string) => q.includes('FROM detailing_reports') && q.includes('auto_claimed = 0');
const isExistingAuto = (q: string) =>
  /SELECT TOP 1 id FROM detailing_reports/.test(q) && q.includes('auto_claimed = 1') && q.includes('failed_at IS NULL');
const isRates = (q: string) => q.includes('FROM fc_runner_rates');
const isJob = (q: string) => q.includes('FROM fc_detailing_jobs');
const isTotals = (q: string) => /SUM\(number_of_detail\)/.test(q);
const isClaimLookup = (q: string) => /SELECT TOP 1 id, source FROM fc_runner_submissions/.test(q);
const isSchemaCheck = (q: string) => /COL_LENGTH\('detailing_reports',\s*'visit_seq'\)/.test(q);
const insertOf = (calls: Call[]) => calls.find((c) => /INSERT INTO detailing_reports/.test(c.query));
const bumpOf = (calls: Call[]) =>
  calls.find((c) => /number_of_detail = COALESCE\(number_of_detail, 0\) \+ 1/.test(c.query));

/** Happy-path routing; `overrides` wins for the guard / existing-auto lookups. */
function routeWith(overrides: { real?: unknown[]; existing?: unknown[]; ready?: number } = {}) {
  return (q: string) =>
    isSchemaCheck(q)
      ? [{ ready: overrides.ready ?? 1 }]
      : isRealGuard(q)
      ? (overrides.real ?? [])
      : isExistingAuto(q)
        ? (overrides.existing ?? [])
        : isRates(q)
          ? [{ amount_sgd: 2 }]
          : isJob(q)
            ? [{ vehicle_number: 'SMR1', detail_id: 'CRSVC1' }]
            : isTotals(q)
              ? [{ numDetails: 2, tripTotal: 4 }]
              : isClaimLookup(q)
                ? []
                : [];
}

describe('autoClaimScopeVisit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetAutoClaimSchemaCache();
  });

  it('skips quietly (one console.error, no writes) until scripts/add-claim-amendments.ts has run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pool, calls } = makePool(routeWith({ ready: 0 }));
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    await autoClaimScopeVisit(ARGS);
    expect(calls.filter((c) => isSchemaCheck(c.query))).toHaveLength(1); // cached per process
    expect(calls.some((c) => /INSERT|UPDATE/.test(c.query))).toBe(false);
    expect(err).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('add-claim-amendments'));
    expect(m.accrueIncentiveForJob).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('the AUTO claim totals use the shared effective-report predicate', async () => {
    const { pool, calls } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(calls.find((c) => isTotals(c.query))!.query).toMatch(/dr\.superseded_at IS NULL/);
  });

  it('inserts one auto row per visit with its own date and visit_seq', async () => {
    const { pool, calls } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    const insert = insertOf(calls)!;
    expect(insert).toBeDefined();
    expect(insert.inputs).toMatchObject({ seq: 2, job: 'J1', user: 'U1', veh: 'SMR1', rate: 2 });
    expect(insert.query).toMatch(/visit_seq/);
    expect(insert.query).toMatch(/CAST\(GETDATE\(\) AS DATE\)/);
    expect(bumpOf(calls)).toBeUndefined();
    // The existing-auto lookup and the guard are both scoped to this visit.
    expect(calls.find((c) => isExistingAuto(c.query))!.query).toMatch(/dr\.visit_seq = @seq/);
    expect(calls.find((c) => isExistingAuto(c.query))!.query).toMatch(/superseded_at IS NULL/);
    expect(calls.find((c) => isRealGuard(c.query))!.query).toMatch(/dr\.visit_seq = @seq/);
    // AUTO claim totals only read effective rows.
    expect(calls.find((c) => isTotals(c.query))!.query).toMatch(/superseded_at IS NULL/);
    const claimInsert = calls.find((c) => /INSERT INTO fc_runner_submissions/.test(c.query))!;
    expect(claimInsert.inputs).toMatchObject({ num: 2, total: 4 });
    expect(m.accrueIncentiveForJob).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'J1', sourceRef: 'CRSVC1' }));
  });

  it('skips when a real report already exists for this visit', async () => {
    const { pool, calls } = makePool(routeWith({ real: [{ id: 'r1' }] }));
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(insertOf(calls)).toBeUndefined();
    expect(calls.some((c) => /fc_runner_submissions/.test(c.query))).toBe(false);
    expect(m.accrueIncentiveForJob).not.toHaveBeenCalled();
  });

  it('skips when this visit already has an auto row', async () => {
    const { pool, calls } = makePool(routeWith({ existing: [{ id: 'drauto_1' }] }));
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(insertOf(calls)).toBeUndefined();
    expect(bumpOf(calls)).toBeUndefined();
    expect(calls.some((c) => /fc_runner_submissions/.test(c.query))).toBe(false);
  });

  it('still auto-claims visit 2 when visit 1 was filed as a real report', async () => {
    // The guard is scoped by seq: a real row for visit 1 is not returned for @seq = 2.
    const { pool, calls } = makePool((q, inputs) =>
      isRealGuard(q) ? (inputs.seq === 1 ? [{ id: 'r1' }] : []) : routeWith()(q),
    );
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(calls.find((c) => isRealGuard(c.query))!.inputs).toMatchObject({ seq: 2 });
    expect(insertOf(calls)!.inputs).toMatchObject({ seq: 2 });
  });

  it('a visit without a seq (legacy pair) writes a NULL visit_seq and matches NULL-seq rows only', async () => {
    const { pool, calls } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit({ ...ARGS, visitSeq: null });
    expect(insertOf(calls)!.inputs).toMatchObject({ seq: null });
    expect(calls.find((c) => isExistingAuto(c.query))!.query).toMatch(/@seq IS NULL AND dr\.visit_seq IS NULL/);
  });
});
