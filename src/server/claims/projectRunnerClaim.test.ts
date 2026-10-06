import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeClaimTotals, projectRunnerClaim, type ClaimExecutor } from './projectRunnerClaim';

type Call = { query: string; inputs: Record<string, unknown> };

/** Minimal mssql-shaped executor: routes each query text to a recordset and records calls. */
function makeExecutor(
  route: (q: string, inputs: Record<string, unknown>) => unknown[],
  rowsAffectedFor: (q: string) => number = () => 1,
) {
  const calls: Call[] = [];
  const executor: ClaimExecutor = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _type: unknown, value?: unknown) {
          inputs[name] = value === undefined ? _type : value;
          return req;
        },
        query: async (q: string) => {
          calls.push({ query: q, inputs });
          return { recordset: route(q, inputs), rowsAffected: [rowsAffectedFor(q)] };
        },
      };
      return req as unknown as ReturnType<ClaimExecutor['request']>;
    },
  };
  return { executor, calls };
}

const RATES = [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }];
const isRates = (q: string) => q.includes('FROM fc_runner_rates');
const isEffective = (q: string) => q.includes('FROM detailing_reports') && q.includes('superseded_at IS NULL');
const isClaimLookup = (q: string) => q.includes('FROM fc_runner_submissions');
const updateOf = (calls: Call[]) => calls.find((c) => /UPDATE fc_runner_submissions\s+SET num_details/.test(c.query));
const deltaInsertOf = (calls: Call[]) => calls.find((c) => /INSERT INTO fc_runner_submission_deltas/.test(c.query));

describe('computeClaimTotals', () => {
  it('sums only effective, non-failed reports and counts amendments', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? [
              { id: 'r2', number_of_detail: 2, major_job_claim: '25', total_trip_allowance: 29, supersedes_report_id: 'r1' },
              { id: 'r3', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null },
            ]
          : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t).toEqual({
      numDetails: 3,
      majorAmount: 25,
      majorTierLabel: 'TIER_2',
      tripTotal: 31,
      reportIds: ['r2', 'r3'],
      amendmentCount: 1,
    });
    const q = calls.find((c) => isEffective(c.query))!.query;
    expect(q).toMatch(/failed_at IS NULL/);
    expect(q).toMatch(/auto_claimed = 0/);
  });

  it('falls back to auto rows when no real report exists', async () => {
    const { executor } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q) && q.includes('auto_claimed = 0')
          ? []
          : isEffective(q)
            ? [{ id: 'a1', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null }]
            : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t.numDetails).toBe(2);
    expect(t.reportIds).toEqual(['a1']);
  });
});

describe('projectRunnerClaim', () => {
  const effective = [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1' }];

  beforeEach(() => vi.clearAllMocks());

  it('PENDING: updates the claim row in place', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? effective
          : isClaimLookup(q)
            ? [{ id: 7, approval_status: 'PENDING', num_details: 1, trip_allowance_total: 2 }]
            : [],
    );
    const r = await projectRunnerClaim(executor, {
      jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'customer added a car', reportId: 'r2',
    });
    expect(r).toEqual({ outcome: 'updated', claimId: 7 });
    expect(updateOf(calls)!.inputs).toMatchObject({
      id: 7, num_details: 2, trip_total: 4, amendment_count: 1, expected_status: 'PENDING',
    });
    expect(updateOf(calls)!.query).toMatch(/approval_status = 'PENDING'/);
    expect(updateOf(calls)!.query).toMatch(/approval_status = @expected_status/);
    expect(deltaInsertOf(calls)).toBeUndefined();
  });

  it('locks the claim row for the transaction', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? effective
          : isClaimLookup(q)
            ? [{ id: 7, approval_status: 'PENDING', num_details: 1, trip_allowance_total: 2 }]
            : [],
    );
    await projectRunnerClaim(executor, {
      jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2',
    });
    expect(calls.find((c) => isClaimLookup(c.query))!.query).toMatch(/WITH \(UPDLOCK, ROWLOCK\)/);
  });

  it('rejects when the claim status changed between read and write', async () => {
    const { executor } = makeExecutor(
      (q) =>
        isRates(q)
          ? RATES
          : isEffective(q)
            ? effective
            : isClaimLookup(q)
              ? [{ id: 7, approval_status: 'PENDING', num_details: 1, trip_allowance_total: 2 }]
              : [],
      (q) => (/UPDATE fc_runner_submissions/.test(q) ? 0 : 1),
    );
    await expect(
      projectRunnerClaim(executor, {
        jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2',
      }),
    ).rejects.toThrow(/status changed/);
  });

  it('APPROVED: rejects when the row was un-approved mid-amendment', async () => {
    const { executor } = makeExecutor(
      (q) =>
        isRates(q)
          ? RATES
          : isEffective(q)
            ? effective
            : isClaimLookup(q)
              ? [{ id: 7, approval_status: 'APPROVED', num_details: 1, trip_allowance_total: 2 }]
              : [],
      (q) => (/UPDATE fc_runner_submissions/.test(q) ? 0 : 1),
    );
    await expect(
      projectRunnerClaim(executor, {
        jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2',
      }),
    ).rejects.toThrow(/status changed/);
  });

  it('APPROVED: leaves the row and writes a PENDING delta for the difference', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? effective
          : isClaimLookup(q)
            ? [{ id: 7, approval_status: 'APPROVED', num_details: 1, trip_allowance_total: 2 }]
            : [],
    );
    const r = await projectRunnerClaim(executor, {
      jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'customer added a car', reportId: 'r2',
    });
    expect(r).toEqual({ outcome: 'delta', claimId: 7 });
    expect(updateOf(calls)).toBeUndefined();
    expect(deltaInsertOf(calls)!.inputs).toMatchObject({
      submission_id: 7, report_id: 'r2', details_delta: 1, amount_delta: 2, reason: 'customer added a car',
    });
  });

  it('REJECTED: reopens the same row as PENDING with the new totals', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? effective
          : isClaimLookup(q)
            ? [{ id: 7, approval_status: 'REJECTED', num_details: 1, trip_allowance_total: 2 }]
            : [],
    );
    const r = await projectRunnerClaim(executor, {
      jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2',
    });
    expect(r).toEqual({ outcome: 'reopened', claimId: 7 });
    expect(updateOf(calls)!.query).toMatch(/approval_status = 'PENDING'/);
    expect(updateOf(calls)!.query).toMatch(/rejection_reason = NULL/);
  });

  it('no claim row yet: inserts one', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? effective
          : /INSERT INTO fc_runner_submissions/.test(q)
            ? [{ id: 9 }]
            : [],
    );
    const r = await projectRunnerClaim(executor, {
      jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2',
    });
    expect(r.outcome).toBe('inserted');
    expect(calls.some((c) => /INSERT INTO fc_runner_submissions/.test(c.query))).toBe(true);
  });
});
