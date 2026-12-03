import { beforeEach, describe, expect, it, vi } from 'vitest';

const txSpies = vi.hoisted(() => ({
  begin: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn().mockResolvedValue(undefined),
}));
const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  projectRunnerClaim: vi.fn(),
  logAudit: vi.fn().mockResolvedValue(undefined),
  resolveVisitEligibility: vi.fn(),
  loadJobTripId: vi.fn(),
  isFollower: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  class Transaction {
    constructor(public pool: { request: () => unknown }) {}
    begin = txSpies.begin;
    commit = txSpies.commit;
    rollback = txSpies.rollback;
  }
  class Request {
    constructor(tx: { pool: { request: () => unknown } }) {
      return tx.pool.request() as never;
    }
  }
  const type = (name: string) => () => name;
  return {
    getPool: m.getPool,
    sql: {
      Transaction,
      Request,
      NVarChar: type('nvarchar'),
      VarChar: type('varchar'),
      Decimal: type('decimal'),
      Int: 'int',
      Bit: 'bit',
      DateTime: 'datetime',
      MAX: 'max',
    },
  };
});
vi.mock('@/server/claims/projectRunnerClaim', async () => {
  const actual = await vi.importActual<typeof import('@/server/claims/projectRunnerClaim')>('@/server/claims/projectRunnerClaim');
  return { ...actual, projectRunnerClaim: m.projectRunnerClaim };
});
vi.mock('@/server/audit', () => ({ logAudit: m.logAudit }));
vi.mock('@/server/sameTrip/follower', () => ({ loadJobTripId: m.loadJobTripId, isReportVisitFollower: m.isFollower }));
vi.mock('@/server/claims/visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));

import { amendDetailingReport, AmendError, resetColumnCache } from './amendReport';

type Call = { query: string; inputs: Record<string, unknown> };

function makePool(route: (q: string, inputs: Record<string, unknown>) => unknown[]) {
  const calls: Call[] = [];
  const request = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input(name: string, _t: unknown, v?: unknown) {
        inputs[name] = v === undefined ? _t : v;
        return req;
      },
      query: async (q: string) => {
        calls.push({ query: q, inputs });
        return { recordset: route(q, inputs), rowsAffected: [1] };
      },
    };
    return req;
  };
  return { pool: { request } as never, calls };
}

const TARGET = {
  id: 'r1',
  detailing_job_id: 'J1',
  mobile_user_id: 'U1',
  number_of_detail: 1,
  major_job_claim: null,
  total_trip_allowance: 2,
  visit_seq: 1,
  superseded_at: null,
  failed_at: null,
  auto_claimed: 0,
};
const isTarget = (q: string) => q.includes('FROM detailing_reports WITH (UPDLOCK, ROWLOCK)');
const isColumns = (q: string) => q.includes('INFORMATION_SCHEMA.COLUMNS');
const isRates = (q: string) => q.includes('FROM fc_runner_rates');
const isDedupe = (q: string) => q.includes('client_report_id = @client_report_id');
const isEmailLookup = (q: string) => q.includes('FROM mobile_users');
const COLUMNS = [
  'id', 'detailing_job_id', 'mobile_user_id', 'vehicle_number', 'number_of_detail', 'major_job_claim',
  'total_trip_allowance', 'remarks', 'visit_seq', 'detail_date', 'submitted_at', 'created_at', 'updated_at',
  'supersedes_report_id', 'superseded_at', 'change_reason', 'amended_by', 'amended_via', 'client_report_id',
  'auto_claimed', 'failed_at', 'failed_by', 'failure_reason', 'failure_reviewed_at', 'failure_reviewed_by',
].map((c) => ({ COLUMN_NAME: c }));
const WEB = { kind: 'WEB' as const, userId: 3, email: 'cce@gb.com', fullName: 'CCE One' };
const MOBILE = { kind: 'MOBILE' as const, mobileUserId: 'U1', email: 'yusni@gb.com', fullName: 'Yusni' };
const ALL_RATES = [
  { key_name: 'per_detail', amount_sgd: 2 },
  { key_name: 'major_tier_1', amount_sgd: 12 },
  { key_name: 'major_tier_2', amount_sgd: 25 },
  { key_name: 'major_tier_3', amount_sgd: 40 },
];
const happyRoute = (q: string) =>
  isTarget(q) ? [TARGET]
    : isColumns(q) ? COLUMNS
      : isRates(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }]
        : isDedupe(q) ? []
          : isEmailLookup(q) ? [{ email: 'yusni@gb.com' }]
            : [];

describe('amendDetailingReport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetColumnCache();
    m.projectRunnerClaim.mockResolvedValue({ outcome: 'updated', claimId: 7 });
    m.loadJobTripId.mockResolvedValue(null);
    m.isFollower.mockResolvedValue(false);
  });

  it('inserts the revision, stamps the target, reprojects and audits — all on one transaction', async () => {
    const { pool, calls } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    const r = await amendDetailingReport({
      reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'customer added a second car',
    });
    expect(r).toMatchObject({
      supersededReportId: 'r1',
      deduped: false,
      previous: { numberOfDetail: 1, totalTripAllowance: 2 },
      current: { numberOfDetail: 2, totalTripAllowance: 4 },
      projection: { outcome: 'updated' },
    });
    expect(r.reportId).not.toBe('r1');
    const insert = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    expect(insert.inputs).toMatchObject({
      target: 'r1', number_of_detail: 2, total_trip_allowance: 4,
      change_reason: 'customer added a second car', amended_by: 'yusni@gb.com', amended_via: 'MOBILE',
    });
    expect(insert.query).toMatch(/\[vehicle_number\]/); // copyable columns are carried over
    expect(insert.query).not.toMatch(/\[submitted_at\],\s*\[submitted_at\]/); // not copied: regenerated
    expect(insert.query).toMatch(/supersedes_report_id/);
    const stamp = calls.find((c) => /UPDATE detailing_reports\s+SET superseded_at = GETDATE\(\)/.test(c.query))!;
    expect(stamp.inputs).toMatchObject({ id: 'r1' });
    expect(calls.findIndex((c) => isTarget(c.query)))
      .toBeLessThan(calls.findIndex((c) => /INSERT INTO detailing_reports/.test(c.query)));
    expect(m.projectRunnerClaim).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'yusni@gb.com',
        reason: 'customer added a second car', reportId: r.reportId,
      }),
      { rates: { per_detail: 2 } },
    );
    expect(txSpies.begin).toHaveBeenCalled();
    expect(txSpies.commit).toHaveBeenCalled();
    expect(txSpies.rollback).not.toHaveBeenCalled();
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      recordTable: 'detailing_reports', recordId: 'r1', fieldName: 'number_of_detail', oldValue: '1', newValue: '2',
    }));
  });

  it('WEB actor: resolves the CCR email from mobile_users for the projection', async () => {
    const { pool } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction by CCE',
    });
    expect(m.projectRunnerClaim).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({ ccrEmail: 'yusni@gb.com' }), expect.anything(),
    );
    expect(m.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 3, userEmail: 'cce@gb.com', userName: 'CCE One' }),
    );
  });

  it('keeps the tier when the patch omits it and recomputes the trip allowance from rates', async () => {
    const { pool, calls } = makePool((q) =>
      isTarget(q) ? [{ ...TARGET, major_job_claim: '25', total_trip_allowance: 27 }]
        : isRates(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }]
          : happyRoute(q));
    m.getPool.mockResolvedValue(pool);
    const r = await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 3 }, changeReason: 'three cars on site',
    });
    expect(r.current).toEqual({ numberOfDetail: 3, majorJobClaim: '25', totalTripAllowance: 25 });
    expect(calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!.inputs)
      .toMatchObject({ major_job_claim: '25', total_trip_allowance: 25 });
  });

  it('409 when the target was already superseded', async () => {
    const { pool } = makePool((q) => (isTarget(q) ? [{ ...TARGET, superseded_at: new Date() }] : []));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    })).rejects.toMatchObject({ status: 409 });
    expect(txSpies.rollback).toHaveBeenCalled();
  });

  it('409 when the target is a failed-visit pay row (reviewed in the Timesheet instead)', async () => {
    const { pool } = makePool((q) => (isTarget(q) ? [{ ...TARGET, failed_at: new Date() }] : []));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/Timesheet/) });
    expect(txSpies.rollback).toHaveBeenCalled();
    expect(txSpies.commit).not.toHaveBeenCalled();
  });

  it('never copies the failed-visit columns onto a revision', async () => {
    const { pool, calls } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    });
    const insert = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    for (const col of ['failed_at', 'failed_by', 'failure_reason', 'failure_reviewed_at', 'failure_reviewed_by']) {
      expect(insert.query).not.toContain(`[${col}]`);
    }
    expect(calls.find((c) => isTarget(c.query))!.query).toMatch(/failed_at/);
  });

  it("403 (not 409) when a mobile user probes another CCR's superseded or failed row", async () => {
    const { pool } = makePool((q) => (isTarget(q) ? [{ ...TARGET, superseded_at: new Date(), failed_at: new Date() }] : []));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({
      reportId: 'r1', actor: { ...MOBILE, mobileUserId: 'U2' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    })).rejects.toMatchObject({ status: 403 });
  });

  it("403 when a mobile user amends another CCR's report", async () => {
    const { pool } = makePool((q) => (isTarget(q) ? [TARGET] : []));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({
      reportId: 'r1', actor: { ...MOBILE, mobileUserId: 'U2' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    })).rejects.toMatchObject({ status: 403 });
  });

  it('404 when the report does not exist', async () => {
    const { pool } = makePool(() => []);
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({
      reportId: 'nope', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    })).rejects.toMatchObject({ status: 404 });
  });

  it('returns the existing amendment on a repeated clientReportId without opening a transaction', async () => {
    const { pool, calls } = makePool((q) => (isDedupe(q)
      ? [{
          id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1',
          prev_number_of_detail: 1, prev_major_job_claim: '25', prev_total_trip_allowance: 27,
        }]
      : []));
    m.getPool.mockResolvedValue(pool);
    const r = await amendDetailingReport({
      reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
      clientReportId: '3f0b1c2e-5d4a-4f6e-8a9b-0c1d2e3f4a5b',
    });
    expect(r).toMatchObject({
      reportId: 'r2', supersededReportId: 'r1', deduped: true, projection: null,
      previous: { numberOfDetail: 1, majorJobClaim: '25', totalTripAllowance: 27 },
      current: { numberOfDetail: 2, majorJobClaim: null, totalTripAllowance: 4 },
    });
    const dedupe = calls.find((c) => isDedupe(c.query))!;
    expect(dedupe.inputs).toMatchObject({ report_id: 'r1', mobile_user_id: 'U1' });
    expect(dedupe.query).toMatch(/supersedes_report_id = @report_id/);
    expect(dedupe.query).toMatch(/mobile_user_id = @mobile_user_id/);
    expect(calls.some((c) => /INSERT INTO detailing_reports/.test(c.query))).toBe(false);
    expect(txSpies.begin).not.toHaveBeenCalled();
  });

  it('does not dedupe when the stored amendment with that clientReportId supersedes a different report', async () => {
    // The DB filters on supersedes_report_id = @report_id; the stored row is for r0, so r1 gets no match.
    const stored = { id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r0' };
    const { pool, calls } = makePool((q, inputs) =>
      isDedupe(q) ? (inputs.report_id === 'r0' ? [stored] : []) : happyRoute(q));
    m.getPool.mockResolvedValue(pool);
    const r = await amendDetailingReport({
      reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
      clientReportId: '3f0b1c2e-5d4a-4f6e-8a9b-0c1d2e3f4a5b',
    });
    expect(r).toMatchObject({ supersededReportId: 'r1', deduped: false, projection: { outcome: 'updated' } });
    expect(r.reportId).not.toBe('r2');
    expect(calls.find((c) => isDedupe(c.query))!.inputs).toMatchObject({ report_id: 'r1', mobile_user_id: 'U1' });
    expect(calls.some((c) => /INSERT INTO detailing_reports/.test(c.query))).toBe(true);
    expect(txSpies.begin).toHaveBeenCalled();
  });

  it('WEB actor dedupe is scoped to the report but not to a CCR', async () => {
    const { pool, calls } = makePool((q) => (isDedupe(q)
      ? [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1' }]
      : []));
    m.getPool.mockResolvedValue(pool);
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
      clientReportId: '3f0b1c2e-5d4a-4f6e-8a9b-0c1d2e3f4a5b',
    });
    const dedupe = calls.find((c) => isDedupe(c.query))!;
    expect(dedupe.inputs).toMatchObject({ report_id: 'r1' });
    expect(dedupe.inputs).not.toHaveProperty('mobile_user_id');
    expect(dedupe.query).not.toMatch(/mobile_user_id = @mobile_user_id/);
  });

  it('rolls back when the projection throws', async () => {
    const { pool } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    m.projectRunnerClaim.mockRejectedValue(new Error('boom'));
    await expect(amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction',
    })).rejects.toThrow('boom');
    expect(txSpies.rollback).toHaveBeenCalled();
    expect(txSpies.commit).not.toHaveBeenCalled();
  });

  describe('mobile tier eligibility', () => {
    const eligible12 = { facts: { ordinal: 5, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim12', reason: null };

    it('a CCR raising the tier gets what the visit qualifies for, checked on the transaction', async () => {
      m.resolveVisitEligibility.mockResolvedValue(eligible12);
      const { pool, calls } = makePool((q) => (isRates(q) ? ALL_RATES : happyRoute(q)));
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 1, majorJobClaim: '40' }, changeReason: 'forgot the major job claim',
      });
      expect(r.current).toEqual({ numberOfDetail: 1, majorJobClaim: '12', totalTripAllowance: 12 });
      expect(calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!.inputs)
        .toMatchObject({ major_job_claim: '12', total_trip_allowance: 12 });
      expect(m.resolveVisitEligibility).toHaveBeenCalledWith(
        expect.objectContaining({ request: expect.any(Function) }), 'J1', { email: 'yusni@gb.com', name: 'Yusni' },
      );
      expect(txSpies.commit).toHaveBeenCalled();
    });

    it('a CCR lowering or keeping the tier is not re-gated (it was enforced at submit)', async () => {
      const { pool } = makePool((q) =>
        isTarget(q) ? [{ ...TARGET, major_job_claim: '40', total_trip_allowance: 42 }] : isRates(q) ? ALL_RATES : happyRoute(q));
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 1, majorJobClaim: '25' }, changeReason: 'over-claimed, correcting',
      });
      expect(r.current.majorJobClaim).toBe('25');
      expect(m.resolveVisitEligibility).not.toHaveBeenCalled();
    });

    it('a WEB actor (CCE) is trusted and skips eligibility', async () => {
      const { pool } = makePool((q) => (isRates(q) ? ALL_RATES : happyRoute(q)));
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: WEB, patch: { numberOfDetail: 1, majorJobClaim: '40' }, changeReason: 'CCE confirmed the major job',
      });
      expect(r.current).toEqual({ numberOfDetail: 1, majorJobClaim: '40', totalTripAllowance: 40 });
      expect(m.resolveVisitEligibility).not.toHaveBeenCalled();
    });
  });

  it('copies only dbo columns and loads the rate card once, handing the rates to the projection', async () => {
    const { pool, calls } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction by CCE',
    });
    expect(calls.find((c) => isColumns(c.query))!.query).toMatch(/TABLE_SCHEMA = 'dbo'/);
    expect(calls.filter((c) => isRates(c.query))).toHaveLength(1);
    expect(m.projectRunnerClaim).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), { rates: expect.objectContaining({ per_detail: 2 }) },
    );
  });

  it('409 when the CCR has no mobile_users account to key the claim on', async () => {
    const { pool } = makePool((q) => (isEmailLookup(q) ? [] : happyRoute(q)));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction by CCE',
    })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/CCR account not found/) });
    expect(m.projectRunnerClaim).not.toHaveBeenCalled();
    expect(txSpies.rollback).toHaveBeenCalled();
  });

  it('writes the new remarks when the patch carries them, else copies the target column', async () => {
    const { pool, calls } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2, remarks: 'second car was a van' }, changeReason: 'late correction by CCE',
    });
    const withRemarks = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    expect(withRemarks.inputs).toMatchObject({ remarks: 'second car was a van' });
    expect(withRemarks.query).toMatch(/@total_trip_allowance, @remarks,/);

    calls.length = 0;
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction by CCE',
    });
    const copied = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    expect(copied.inputs).not.toHaveProperty('remarks');
    expect(copied.query).toMatch(/@total_trip_allowance, \[remarks\],/);
  });

  it('keeps the original report day: detail_date is set explicitly, never copied as-is', async () => {
    const { pool, calls } = makePool(happyRoute);
    m.getPool.mockResolvedValue(pool);
    await amendDetailingReport({
      reportId: 'r1', actor: WEB, patch: { numberOfDetail: 2 }, changeReason: 'late correction by CCE',
    });
    const insert = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    expect(insert.query).toMatch(/COALESCE\(\[detail_date\], CAST\(\[submitted_at\] AS DATE\)\)/);
    // Exactly one [detail_date] in the column list (the explicit one) — not also in the generic copy list.
    expect(insert.query.match(/\[detail_date\]/g)).toHaveLength(2); // column list + the COALESCE source
    expect(insert.query).not.toMatch(/\[detail_date\],\s*\[submitted_at\]/);
  });

  it('AmendError exposes a stable name and status', () => {
    const e = new AmendError('x', 409);
    expect(e.name).toBe('AmendError');
    expect(e.status).toBe(409);
  });

  describe('Same Trip follower rows', () => {
    const DATED = { ...TARGET, number_of_detail: 0, total_trip_allowance: 0, detail_date: new Date('2026-12-02T16:00:00.000Z') /* DATE 2026-12-03 as the SGT driver returns it */ };
    const route = (q: string) => (isTarget(q) ? [DATED] : happyRoute(q));

    it('clamps an amend to 0 details / no tier / $0 (own visit day, SGT fallback), whatever the patch says', async () => {
      m.loadJobTripId.mockResolvedValue('trip_1');
      m.isFollower.mockResolvedValue(true);
      const { pool, calls } = makePool(route);
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 3, majorJobClaim: '25' }, changeReason: 'fix remarks please',
      });
      expect(r.current).toEqual({ numberOfDetail: 0, majorJobClaim: null, totalTripAllowance: 0 });
      expect(calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!.inputs)
        .toMatchObject({ number_of_detail: 0, total_trip_allowance: 0, major_job_claim: null });
      expect(m.isFollower).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        jobId: 'J1', visitSeq: 1, fallbackDayIso: '2026-12-03', who: { email: 'yusni@gb.com', name: 'Yusni' },
      }));
    });

    it('a WEB (office) amend is clamped too, and 0 details is accepted as input', async () => {
      m.loadJobTripId.mockResolvedValue('trip_1');
      m.isFollower.mockResolvedValue(true);
      const { pool } = makePool(route);
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: WEB, patch: { numberOfDetail: 0 }, changeReason: 'retro same-trip link',
      });
      expect(r.current.totalTripAllowance).toBe(0);
    });

    it('a WEB amend matches the CCR by email AND name (name-only visits)', async () => {
      m.loadJobTripId.mockResolvedValue('trip_1');
      m.isFollower.mockResolvedValue(true);
      const { pool } = makePool((q) => (q.includes('FROM mobile_users') ? [{ email: 'yusni@gb.com', full_name: 'Yusni Bin' }] : route(q)));
      m.getPool.mockResolvedValue(pool);
      await amendDetailingReport({ reportId: 'r1', actor: WEB, patch: { numberOfDetail: 1 }, changeReason: 'office correction' });
      expect(m.isFollower).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ who: { email: 'yusni@gb.com', name: 'Yusni Bin' } }));
    });

    it('a lead row amends normally', async () => {
      m.loadJobTripId.mockResolvedValue('trip_1');
      const { pool } = makePool(happyRoute);
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'customer added a second car',
      });
      expect(r.current).toMatchObject({ numberOfDetail: 2, totalTripAllowance: 4 });
    });

    it('unlinked job / column absent: no follower lookup', async () => {
      const { pool } = makePool(happyRoute);
      m.getPool.mockResolvedValue(pool);
      await amendDetailingReport({
        reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'customer added a second car',
      });
      expect(m.isFollower).not.toHaveBeenCalled();
    });

    it('a follower-check failure amends normally (logged)', async () => {
      m.loadJobTripId.mockRejectedValue(new Error('boom'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { pool } = makePool(happyRoute);
      m.getPool.mockResolvedValue(pool);
      const r = await amendDetailingReport({
        reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'customer added a second car',
      });
      expect(r.current.numberOfDetail).toBe(2);
    });
  });
});
