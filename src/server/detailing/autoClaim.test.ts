import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  accrueIncentiveForJob: vi.fn().mockResolvedValue(undefined),
  isFollower: vi.fn().mockResolvedValue(false),
  zeroPay: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  const type = (name: string) => () => name;
  return {
    getPool: m.getPool,
    sql: { NVarChar: type('nvarchar'), VarChar: type('varchar'), Decimal: type('decimal'), Int: 'int', MAX: 'max' },
  };
});
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: m.accrueIncentiveForJob }));
vi.mock('@/server/sameTrip/follower', () => ({ isSameTripFollower: m.isFollower, recordSameTripZeroPay: m.zeroPay }));

import { autoClaimScopeVisit, stampMajorJobClaim, __resetAutoClaimSchemaCache } from './autoClaim';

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
    m.isFollower.mockResolvedValue(false);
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

describe('Same Trip follower', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetAutoClaimSchemaCache();
  });

  it('still inserts the one auto row per visit, at 0 details and $0', async () => {
    m.isFollower.mockResolvedValue(true);
    const { pool, calls } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(insertOf(calls)!.inputs).toMatchObject({ seq: 2, job: 'J1', details: 0, rate: 0 });
    expect(m.isFollower).toHaveBeenCalledWith(pool, expect.objectContaining({ jobId: 'J1', seq: 2, outcome: 'COMPLETED', who: { email: 'c@gb.com', name: null } }));
    // The claim totals are the SUM of the (zero) rows.
    expect(calls.some((c) => isTotals(c.query))).toBe(true);
  });

  it('records the history line and accrues no incentive for a follower (I-1, M-7)', async () => {
    m.isFollower.mockResolvedValue(true);
    const { pool } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(m.zeroPay).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'J1', actorEmail: 'c@gb.com' }));
    expect(m.accrueIncentiveForJob).not.toHaveBeenCalled();
  });

  it('a lead accrues its incentive and writes no follower line', async () => {
    m.isFollower.mockResolvedValue(false);
    const { pool } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(m.accrueIncentiveForJob).toHaveBeenCalledTimes(1);
    expect(m.zeroPay).not.toHaveBeenCalled();
  });

  it('a lead visit is unchanged (1 detail at the per-detail rate)', async () => {
    m.isFollower.mockResolvedValue(false);
    const { pool, calls } = makePool(routeWith());
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit(ARGS);
    expect(insertOf(calls)!.inputs).toMatchObject({ details: 1, rate: 2 });
  });
});

describe('stampMajorJobClaim on a Same Trip follower row', () => {
  it('adds no tier and no detail raise to a 0-detail row', async () => {
    const { pool, calls } = makePool((q) =>
      /FROM fc_runner_rates/.test(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }]
        : /FROM fc_runner_submissions/.test(q) ? [{ id: 5, approval_status: 'PENDING', major_claim_amount: null, trip_allowance_total: 0, num_details: 0 }]
        : /FROM detailing_reports/.test(q) ? [{ id: 'drauto_1', major_job_claim: null, total_trip_allowance: 0, number_of_detail: 0 }]
        : []);
    m.getPool.mockResolvedValue(pool);
    await stampMajorJobClaim({ jobId: 'J1', mobileUserId: 'U1', email: 'c@gb.com', majorJobClaim: '25', numberOfDetail: 3 });
    expect(calls.some((c) => /UPDATE|INSERT/.test(c.query))).toBe(false);
  });
});

describe('stampMajorJobClaim visit-scoped row pick (M-3)', () => {
  it('stamps only the visit\'s own effective row by visit_seq', async () => {
    const { pool, calls } = makePool((q) =>
      isSchemaCheck(q) ? [{ ready: 1 }]
        : /FROM fc_runner_rates/.test(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }]
        : /FROM fc_runner_submissions/.test(q) ? []
        : /FROM detailing_reports dr/.test(q) ? [{ id: 'drauto_2', major_job_claim: null, total_trip_allowance: 2, number_of_detail: 1 }]
        : []);
    m.getPool.mockResolvedValue(pool);
    __resetAutoClaimSchemaCache();
    await stampMajorJobClaim({ jobId: 'J1', mobileUserId: 'U1', email: 'c@gb.com', majorJobClaim: '25', visitSeq: 2 });
    const pick = calls.find((c) => /FROM detailing_reports dr/.test(c.query))!;
    expect(pick.inputs).toMatchObject({ seq: 2 });
    expect(pick.query).toMatch(/dr\.visit_seq = @seq/);
    expect(pick.query).toMatch(/superseded_at IS NULL/);
    expect(calls.find((c) => /UPDATE detailing_reports/.test(c.query))!.inputs).toMatchObject({ id: 'drauto_2' });
  });
});

describe('stampMajorJobClaim with a null visitSeq keeps the legacy pick (N-2)', () => {
  it('does not narrow to one visit', async () => {
    const { pool, calls } = makePool((q) =>
      isSchemaCheck(q) ? [{ ready: 1 }]
        : /FROM fc_runner_rates/.test(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }]
        : /FROM fc_runner_submissions/.test(q) ? []
        : /FROM detailing_reports dr/.test(q) ? [{ id: 'drauto_1', major_job_claim: null, total_trip_allowance: 2, number_of_detail: 1 }]
        : []);
    m.getPool.mockResolvedValue(pool);
    __resetAutoClaimSchemaCache();
    await stampMajorJobClaim({ jobId: 'J1', mobileUserId: 'U1', email: 'c@gb.com', majorJobClaim: '25', visitSeq: null });
    const pick = calls.find((c) => /FROM detailing_reports dr/.test(c.query))!;
    expect(pick.inputs).not.toHaveProperty('seq');
    expect(pick.query).not.toMatch(/visit_seq/);
  });
});
