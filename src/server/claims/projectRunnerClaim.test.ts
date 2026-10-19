import { describe, expect, it } from 'vitest';
import { computeClaimTotals, loadRates, projectRunnerClaim, round2, type ClaimExecutor } from './projectRunnerClaim';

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

const RATES = [
  { key_name: 'per_detail', amount_sgd: 2 },
  { key_name: 'major_tier_1', amount_sgd: 12 },
  { key_name: 'major_tier_2', amount_sgd: 25 },
];
const ARGS = { jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2' };
const claimRow = (approval_status: string | null) => [{ id: 7, approval_status, num_details: 1, trip_allowance_total: 2 }];
const isRates = (q: string) => q.includes('FROM fc_runner_rates');
const isEffective = (q: string) =>
  q.includes('FROM detailing_reports') && q.includes('superseded_at IS NULL') && !q.includes('failed_at IS NOT NULL');
const isFailed = (q: string) => q.includes('FROM detailing_reports') && q.includes('failed_at IS NOT NULL');
const isClaimLookup = (q: string) => q.includes('FROM fc_runner_submissions');
const isHopCount = (q: string) => q.includes('superseded_at IS NOT NULL');
const updateOf = (calls: Call[]) => calls.find((c) => /UPDATE fc_runner_submissions\s+SET num_details/.test(c.query));
const deltaInsertOf = (calls: Call[]) => calls.find((c) => /INSERT INTO fc_runner_submission_deltas/.test(c.query));
const isApprovedDeltaSum = (q: string) =>
  q.includes('FROM fc_runner_submission_deltas') && q.includes("approval_status = 'APPROVED'") && /SUM\(/.test(q);
const voidOf = (calls: Call[]) =>
  calls.find((c) => /UPDATE fc_runner_submission_deltas\s+SET approval_status = 'REJECTED'/.test(c.query));

describe('computeClaimTotals', () => {
  it('sums only effective, non-failed reports and counts amendments', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isHopCount(q) ? [{ n: 1 }] : isRates(q)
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

  describe('per-visit merge of real and auto rows', () => {
    const isReal = (q: string) => isEffective(q) && q.includes('auto_claimed = 0');
    const isAuto = (q: string) => isEffective(q) && q.includes('auto_claimed = 1');

    it('visit 1 filed + visit 2 auto-claimed: both visits count', async () => {
      const { executor } = makeExecutor((q) =>
        isRates(q)
          ? RATES
          : isReal(q)
            ? [{ id: 'r1', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null, visit_seq: 1, submitted_at: '2026-10-01T10:00:00Z' }]
            : isAuto(q)
              ? [{ id: 'drauto_2', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null, visit_seq: 2, submitted_at: '2026-10-02T10:00:00Z' }]
              : [],
      );
      const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
      expect(t.numDetails).toBe(3);
      expect(t.tripTotal).toBe(6);
      expect(t.reportIds).toEqual(['r1', 'drauto_2']);
    });

    it('same visit filed and auto-claimed: only the filed row counts', async () => {
      const { executor } = makeExecutor((q) =>
        isRates(q)
          ? RATES
          : isReal(q)
            ? [{ id: 'r1', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null, visit_seq: 1, submitted_at: '2026-10-01T12:00:00Z' }]
            : isAuto(q)
              ? [{ id: 'drauto_1', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null, visit_seq: 1, submitted_at: '2026-10-01T10:00:00Z' }]
              : [],
      );
      const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
      expect(t.numDetails).toBe(2);
      expect(t.tripTotal).toBe(4);
      expect(t.reportIds).toEqual(['r1']);
    });

    it('merged rows are ordered by submitted_at then id across kinds', async () => {
      const { executor } = makeExecutor((q) =>
        isRates(q)
          ? RATES
          : isReal(q)
            ? [{ id: 'r2', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null, visit_seq: 2, submitted_at: '2026-10-03T10:00:00Z' }]
            : isAuto(q)
              ? [{ id: 'drauto_1', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null, visit_seq: 1, submitted_at: '2026-10-01T10:00:00Z' }]
              : [],
      );
      const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
      expect(t.reportIds).toEqual(['drauto_1', 'r2']);
    });

    it('no visit_seq on either side (legacy rows): the filed rows win wholesale', async () => {
      const { executor } = makeExecutor((q) =>
        isRates(q)
          ? RATES
          : isReal(q)
            ? [{ id: 'r1', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null, visit_seq: null }]
            : isAuto(q)
              ? [
                  { id: 'drauto_a', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null, visit_seq: null },
                  { id: 'drauto_b', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null, visit_seq: null },
                ]
              : [],
      );
      const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
      expect(t.numDetails).toBe(2);
      expect(t.reportIds).toEqual(['r1']);
    });

    it('legacySchema: never selects visit_seq and still lets real rows win wholesale', async () => {
      const { executor, calls } = makeExecutor((q) =>
        isRates(q)
          ? RATES
          : q.includes('FROM detailing_reports') && q.includes('auto_claimed = 0')
            ? [{ id: 'r1', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4 }]
            : q.includes('FROM detailing_reports') && !q.includes('failed_at IS NOT NULL')
              ? [{ id: 'drauto_a', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2 }]
              : [],
      );
      const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' }, { legacySchema: true });
      expect(t.reportIds).toEqual(['r1']);
      for (const c of calls.filter((c) => c.query.includes('FROM detailing_reports'))) {
        expect(c.query).not.toMatch(/visit_seq/);
      }
    });
  });

  it('adds only the TIER_1 money of effective failed visits, like failedVisitClaim does', async () => {
    const { executor } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isFailed(q)
          ? [{ id: 'drfail_1', number_of_detail: 1, major_job_claim: '12', total_trip_allowance: 14, supersedes_report_id: null }]
          : isEffective(q)
            ? [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null }]
            : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t).toEqual({
      numDetails: 2,
      majorAmount: 12,
      majorTierLabel: 'TIER_1',
      tripTotal: 16,
      reportIds: ['r2', 'drfail_1'],
      amendmentCount: 0,
    });
  });

  it('caps failed-visit TIER_1 at one per claim, like upsertTierOneClaim', async () => {
    const { executor } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isFailed(q)
          ? [
              { id: 'drfail_1', number_of_detail: 1, major_job_claim: '12', total_trip_allowance: 14, supersedes_report_id: null },
              { id: 'drfail_2', number_of_detail: 1, major_job_claim: '12', total_trip_allowance: 14, supersedes_report_id: null },
            ]
          : isEffective(q)
            ? [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null }]
            : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t.majorAmount).toBe(12);
    expect(t.tripTotal).toBe(16);
    expect(t.majorTierLabel).toBe('TIER_1');
    expect(t.reportIds).toEqual(['r2', 'drfail_1', 'drfail_2']);
  });

  it('skips the failed-visit TIER_1 when a real report already carries a tier (mirrors upsertTierOneClaim)', async () => {
    const { executor } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isFailed(q)
          ? [{ id: 'drfail_1', number_of_detail: 1, major_job_claim: '12', total_trip_allowance: 14, supersedes_report_id: null }]
          : isEffective(q)
            ? [{ id: 'r2', number_of_detail: 2, major_job_claim: '25', total_trip_allowance: 29, supersedes_report_id: null }]
            : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t.majorAmount).toBe(25);
    expect(t.tripTotal).toBe(29);
    expect(t.majorTierLabel).toBe('TIER_2');
    expect(t.reportIds).toEqual(['r2', 'drfail_1']);
  });

  it('legacySchema: sums without the superseded predicate or the supersedes column', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : q.includes('FROM detailing_reports') && !q.includes('failed_at IS NOT NULL')
          ? [{ id: 'r1', number_of_detail: 2, major_job_claim: '25', total_trip_allowance: 29 }]
          : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' }, { legacySchema: true });
    expect(t).toMatchObject({ numDetails: 2, majorAmount: 25, tripTotal: 29, amendmentCount: 0, reportIds: ['r1'] });
    const reportQueries = calls.filter((c) => c.query.includes('FROM detailing_reports')).map((c) => c.query);
    expect(reportQueries.length).toBeGreaterThan(0);
    for (const q of reportQueries) {
      expect(q).not.toMatch(/superseded_at|supersedes_report_id/);
      expect(q).toMatch(/auto_claimed/);
    }
  });

  it('composes a legacy row without a stored trip total: the tier flat, no per-detail base', async () => {
    const { executor } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? [{ id: 'r1', number_of_detail: 3, major_job_claim: '25', total_trip_allowance: null, supersedes_report_id: null }]
          : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t.tripTotal).toBe(25);
    expect(t.majorAmount).toBe(25);
  });
});

describe('projectRunnerClaim', () => {
  const effective = [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1' }];

  it('PENDING: updates the claim row in place', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isHopCount(q) ? [{ n: 1 }] : isRates(q)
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

  it('no claim row yet: throws when the INSERT yields no id', async () => {
    const { executor } = makeExecutor((q) => (isRates(q) ? RATES : isEffective(q) ? effective : []));
    await expect(projectRunnerClaim(executor, ARGS)).rejects.toThrow(/INSERT returned no id/);
  });

  it('locks the claim row before computing totals', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective : isClaimLookup(q) ? claimRow('PENDING') : [],
    );
    await projectRunnerClaim(executor, ARGS);
    expect(calls[0].query).toMatch(/FROM fc_runner_submissions WITH \(UPDLOCK, ROWLOCK\)/);
  });

  it('uses rates handed in instead of loading the rate card again', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective : isClaimLookup(q) ? claimRow('PENDING') : [],
    );
    const r = await projectRunnerClaim(executor, ARGS, { rates: { per_detail: 2 } });
    expect(r).toEqual({ outcome: 'updated', claimId: 7 });
    expect(calls.some((c) => isRates(c.query))).toBe(false);
  });

  it('legacy NULL status is treated as PENDING', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective : isClaimLookup(q) ? claimRow(null) : [],
    );
    const r = await projectRunnerClaim(executor, ARGS);
    expect(r).toEqual({ outcome: 'updated', claimId: 7 });
    expect(updateOf(calls)!.inputs).toMatchObject({ expected_status: 'PENDING' });
    expect(updateOf(calls)!.query).toMatch(/approval_status IS NULL AND @expected_status = 'PENDING'/);
    expect(updateOf(calls)!.query).toMatch(/source = 'MOBILE'/);
  });

  it('APPROVED: an amendment that lowers the count writes a negative delta and stamps derived ids', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q)
        ? RATES
        : isEffective(q)
          ? effective
          : isClaimLookup(q)
            ? [{ id: 7, approval_status: 'APPROVED', num_details: 4, trip_allowance_total: 8 }]
            : [],
    );
    const r = await projectRunnerClaim(executor, ARGS);
    expect(r).toEqual({ outcome: 'delta', claimId: 7 });
    expect(deltaInsertOf(calls)!.inputs).toMatchObject({ details_delta: -2, amount_delta: -4 });
    const bump = calls.find((c) => /SET amendment_count = @amendment_count/.test(c.query))!;
    expect(bump.query).toMatch(/derived_from_report_ids = @derived/);
    expect(bump.inputs).toMatchObject({ derived: '["r2"]' });
  });

  describe('APPROVED: one net PENDING delta per claim', () => {
    const approvedClaim = [{ id: 7, approval_status: 'APPROVED', num_details: 1, trip_allowance_total: 2 }];
    const reports = (n: number) => [
      { id: 'r9', number_of_detail: n, major_job_claim: null, total_trip_allowance: n * 2, supersedes_report_id: 'r1' },
    ];

    it('a second amendment voids the still-PENDING delta and writes the net against approved money', async () => {
      // Run 1: approved row has 1 detail, the report now says 2 → +1 PENDING.
      const first = makeExecutor((q) =>
        isRates(q) ? RATES : isEffective(q) ? reports(2) : isClaimLookup(q) ? approvedClaim
          : isApprovedDeltaSum(q) ? [{ details: 0, amount: 0 }] : [],
      );
      await projectRunnerClaim(first.executor, ARGS);
      expect(deltaInsertOf(first.calls)!.inputs).toMatchObject({ details_delta: 1, amount_delta: 2 });

      // Run 2: the +1 is still PENDING (not in the approved sum); report now says 3.
      const second = makeExecutor((q) =>
        isRates(q) ? RATES : isEffective(q) ? reports(3) : isClaimLookup(q) ? approvedClaim
          : isApprovedDeltaSum(q) ? [{ details: 0, amount: 0 }] : [],
      );
      const r = await projectRunnerClaim(second.executor, ARGS);
      expect(r).toEqual({ outcome: 'delta', claimId: 7 });
      const voided = voidOf(second.calls)!;
      expect(voided.query).toMatch(/WHERE submission_id = @submission_id AND approval_status = 'PENDING'/);
      expect(voided.query).toMatch(/rejection_reason = 'Superseded by a later amendment'/);
      expect(voided.query).not.toMatch(/approved_at/); // nobody approved it — a void is not a decision
      expect(voided.inputs).toMatchObject({ submission_id: 7 });
      expect(deltaInsertOf(second.calls)!.inputs).toMatchObject({ details_delta: 2, amount_delta: 4 });
      // Void before insert so the new delta is the only PENDING one.
      expect(second.calls.indexOf(voided)).toBeLessThan(second.calls.indexOf(deltaInsertOf(second.calls)!));
    });

    it('an already-APPROVED delta is part of the baseline, so the new delta is only the increment', async () => {
      const { executor, calls } = makeExecutor((q) =>
        isRates(q) ? RATES : isEffective(q) ? reports(3) : isClaimLookup(q) ? approvedClaim
          : isApprovedDeltaSum(q) ? [{ details: 1, amount: 2 }] : [],
      );
      await projectRunnerClaim(executor, ARGS);
      const sum = calls.find((c) => isApprovedDeltaSum(c.query))!;
      expect(sum.query).toMatch(/COALESCE\(SUM\(/);
      expect(sum.inputs).toMatchObject({ submission_id: 7 });
      expect(deltaInsertOf(calls)!.inputs).toMatchObject({ details_delta: 1, amount_delta: 2 });
    });

    it('a zero net delta voids stale PENDING deltas but inserts nothing', async () => {
      const { executor, calls } = makeExecutor((q) =>
        isRates(q) ? RATES : isEffective(q) ? reports(2) : isClaimLookup(q) ? approvedClaim
          : isApprovedDeltaSum(q) ? [{ details: 1, amount: 2 }] : [],
      );
      const r = await projectRunnerClaim(executor, ARGS);
      expect(r).toEqual({ outcome: 'delta', claimId: 7 });
      expect(voidOf(calls)).toBeDefined();
      expect(deltaInsertOf(calls)).toBeUndefined();
      expect(calls.some((c) => /SET amendment_count = @amendment_count/.test(c.query))).toBe(true);
    });
  });
});

describe('shared helpers', () => {
  it('round2 rounds to cents', () => {
    expect(round2(1.005)).toBe(1); // float: 1.005 is 1.00499…
    expect(round2(2.675)).toBe(2.67);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });

  it('loadRates reads the active rate card as a key → amount map', async () => {
    const { executor, calls } = makeExecutor((q) => (isRates(q) ? RATES : []));
    expect(await loadRates(executor)).toEqual({ per_detail: 2, major_tier_1: 12, major_tier_2: 25 });
    expect(calls[0].query).toMatch(/active = 1/);
  });
});
