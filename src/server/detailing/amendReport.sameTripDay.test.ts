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
  loadDayVisits: vi.fn(),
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
vi.mock('@/server/claims/visitDay', async (orig) => ({
  ...(await orig<typeof import('@/server/claims/visitDay')>()),
  loadDayVisits: m.loadDayVisits,
}));
vi.mock('@/server/claims/visitEligibility', async (orig) => ({
  ...(await orig<typeof import('@/server/claims/visitEligibility')>()),
  resolveVisitEligibility: m.resolveVisitEligibility,
}));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: vi.fn() }));

import { amendDetailingReport, resetColumnCache } from './amendReport';
import { __resetSameTripCache } from '@/server/sameTrip/schema';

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
const MOBILE = { kind: 'MOBILE' as const, mobileUserId: 'U1', email: 'yusni@gb.com', fullName: 'Yusni' };
const happyRoute = (q: string) =>
  isTarget(q) ? [TARGET]
    : isColumns(q) ? COLUMNS
      : isRates(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }]
        : isDedupe(q) ? []
          : isEmailLookup(q) ? [{ email: 'yusni@gb.com' }]
            : [];


// What the SGT-server driver (useUTC:false) returns for DATE 2026-12-03: local midnight.
const DEC3_DATE = new Date('2026-12-02T16:00:00.000Z');
const ROW = { ...TARGET, number_of_detail: 0, total_trip_allowance: 0, visit_seq: 1, detail_date: DEC3_DATE };
const visit = (jobId: string, at: string, runId: string, sameTrip = false) => ({
  jobId, seq: 1, at, outcome: 'COMPLETED', startedAt: null, early: false, tripId: 'trip_1', sameTrip, runId,
});
const jobRow = (completedAt: string) => ({
  workshop_scopes: JSON.stringify([{ workshop: 'W', scope: 'S', seq: 1, ccrEmail: 'yusni@gb.com', completed: true, completedAt }]),
  same_trip_id: 'trip_1',
});
const routeFor = (job: object, row = ROW) => (q: string) =>
  isTarget(q) ? [row]
    : /COL_LENGTH\('fc_detailing_jobs', 'same_trip_id'\)/.test(q) ? [{ ready: 1 }]
      : /SELECT same_trip_id FROM fc_detailing_jobs/.test(q) ? [{ same_trip_id: 'trip_1' }]
        : /SELECT workshop_scopes, same_trip_id/.test(q) ? [job]
          : happyRoute(q);

describe('amend follower day comes from the visit pair (N-1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetColumnCache();
    __resetSameTripCache();
    m.projectRunnerClaim.mockResolvedValue({ outcome: 'updated', claimId: 7 });
  });
  const amend = () => amendDetailingReport({
    reportId: 'r1', actor: MOBILE, patch: { numberOfDetail: 2 }, changeReason: 'amended the next day',
  });

  it('a follower amended the next day stays $0 (day 2026-12-03 from completedAt, not the DATE column)', async () => {
    m.loadDayVisits.mockImplementation(async (_p: unknown, _w: unknown, day: string) =>
      day === '2026-12-03' ? [visit('A', '2026-12-03T02:00:00.000Z', 'A:1'), visit('J1', '2026-12-03T09:50:00.000Z', 'A:1', true)] : []);
    const { pool } = makePool(routeFor(jobRow('2026-12-03T09:50:00.000Z')));
    m.getPool.mockResolvedValue(pool);
    const r = await amend();
    expect(m.loadDayVisits).toHaveBeenCalledWith(expect.anything(), expect.anything(), '2026-12-03');
    expect(r.current).toEqual({ numberOfDetail: 0, majorJobClaim: null, totalTripAllowance: 0 });
  });

  it('a next-day lone lead keeps its $2 (not clamped by the previous day\'s trip run)', async () => {
    const aDec2 = { ...visit('A', '2026-12-02T02:00:00.000Z', 'A:1'), seq: 1 };
    m.loadDayVisits.mockImplementation(async (_p: unknown, _w: unknown, day: string) =>
      day === '2026-12-03' ? [visit('J1', '2026-12-03T09:50:00.000Z', 'J1:1')] : [aDec2]);
    const lead = { ...ROW, number_of_detail: 1, total_trip_allowance: 2 };
    const { pool } = makePool(routeFor(jobRow('2026-12-03T09:50:00.000Z'), lead));
    m.getPool.mockResolvedValue(pool);
    const r = await amend();
    expect(r.current).toMatchObject({ numberOfDetail: 2, totalTripAllowance: 4 });
  });

  it('falls back to the DATE column read as SGT (not toISOString) when no pair is found', async () => {
    m.loadDayVisits.mockResolvedValue([]);
    const { pool } = makePool(routeFor({ workshop_scopes: '[]', same_trip_id: 'trip_1' }));
    m.getPool.mockResolvedValue(pool);
    await amend();
    expect(m.loadDayVisits).toHaveBeenCalledWith(expect.anything(), expect.anything(), '2026-12-03');
  });
});
