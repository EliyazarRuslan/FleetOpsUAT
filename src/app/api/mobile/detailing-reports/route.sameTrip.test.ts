import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
  getDetailingLock: vi.fn(),
  accrueIncentiveForJob: vi.fn(),
  recordGeocodedPing: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  resolveVisitEligibility: vi.fn(),
  recordJobAction: vi.fn(),
  earlyJobPaysForReport: vi.fn(),
  releaseToVendor: vi.fn(),
  getLinkedWebAccount: vi.fn(),
  checkSubmitSignatures: vi.fn(),
  isFollower: vi.fn(),
  zeroPay: vi.fn(),
  hasColumn: vi.fn(),
}));

vi.mock('@/server/sameTrip/follower', () => ({ isReportVisitFollower: m.isFollower, recordSameTripZeroPay: m.zeroPay }));
vi.mock('@/server/sameTrip/schema', () => ({ hasSameTripColumn: m.hasColumn }));
vi.mock('@/server/jobMarking/signatureCheck', () => ({ checkSubmitSignatures: m.checkSubmitSignatures }));

vi.mock('@/server/vendorPortal/release', () => ({ releaseToVendor: m.releaseToVendor }));
vi.mock('@/server/sessionAccount', () => ({ getLinkedWebAccount: m.getLinkedWebAccount }));

vi.mock('@/server/claims/visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));
vi.mock('@/server/claims/earlyJobReport', () => ({ earlyJobPaysForReport: m.earlyJobPaysForReport }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: {
    Transaction: class {
      constructor(public pool: { request: () => object }) {}
      begin = vi.fn();
      commit = m.commit;
      rollback = m.rollback;
    },
    Request: class {
      constructor(tx: { pool: { request: () => object } }) { return tx.pool.request(); }
    },
    NVarChar: Object.assign((n: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int',
    Decimal: (p: number, s: number) => `Decimal(${p},${s})`,
    Bit: 'Bit',
  },
}));
vi.mock('@/server/mobile/detailingReportStore', () => ({
  findDetailingReport: (_executor: unknown, userId: string, clientId: string) => m.findFirst({ userId, clientId }),
  createDetailingReport: (_executor: unknown, input: unknown) => m.create(input),
  completeDetailingDispatch: () => m.updateMany(),
}));
vi.mock('@/server/mobile/completionLock', () => ({
  getDetailingLock: m.getDetailingLock,
}));
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: m.accrueIncentiveForJob }));
vi.mock('@/server/geocode', () => ({ recordGeocodedPing: m.recordGeocodedPing }));
vi.mock('@/server/detailingPhotos', () => ({
  mergeDetailingJobPhotoUrls: vi.fn(),
  appendVisitPhotos: vi.fn(),
  mergeChecklistPhotos: vi.fn(),
}));

import { __resetVepColumnsCache } from '@/server/mobile/reportVepColumns';
import { __resetAmendmentColumnsCache } from '@/server/mobile/reportAmendmentColumns';
import { POST } from './route';

/** Pool that answers every SELECT with `rows` (empty recordset by default). */
function makePool(rows: Record<string, unknown>[] = []) {
  return {
    request: vi.fn(() => {
      const c: Record<string, unknown> = {};
      c.input = vi.fn(() => c);
      c.query = vi.fn(async (q: string) => ({ recordset: q.includes('sp_getapplock') ? [{ result: 0 }] : q.includes('COL_LENGTH') ? [{ ready: 1 }] : rows, rowsAffected: [1] }));
      return c;
    }),
  };
}

function reportReq(body: unknown) {
  return new NextRequest('http://localhost/api/mobile/detailing-reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const PAYLOAD = {
  clientReportId: 'crid-1',
  detailingJobId: 'job-1',
  vehicleNumber: 'SGP1234A',
  jobPic: 'Ravi Kumar',
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetVepColumnsCache();
  __resetAmendmentColumnsCache();
  m.getMobileUserFromRequest.mockResolvedValue({
    id: 'mu-1',
    email: 'ravi@goldbellcorp.com',
    fullName: 'Ravi Kumar',
  });
  m.getDetailingLock.mockResolvedValue({ locked: false });
  // Default: the visit is eligible for the $25 most claim tests send.
  m.resolveVisitEligibility.mockResolvedValue({ facts: { ordinal: 5, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim25', reason: null });
  m.recordJobAction.mockResolvedValue(undefined);
  m.earlyJobPaysForReport.mockResolvedValue(false);
  m.findFirst.mockResolvedValue(null);
  m.create.mockResolvedValue({ id: 'rep-1' });
  m.updateMany.mockResolvedValue({ count: 1 });
  m.accrueIncentiveForJob.mockResolvedValue(undefined);
  m.getPool.mockResolvedValue(makePool());
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
  m.releaseToVendor.mockResolvedValue({ kind: 'RELEASED', quotationId: 1, vendorId: 'v-1' });
  m.getLinkedWebAccount.mockResolvedValue({ id: 42 });
  m.checkSubmitSignatures.mockResolvedValue({ ok: true });
});


const CLAIM = { ...PAYLOAD, numberOfDetail: 3, majorJobClaim: '25', totalTripAllowance: 25 };
const LEAD = { facts: { ordinal: 5, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim25', reason: null };

beforeEach(() => {
  m.hasColumn.mockResolvedValue(true);
  m.isFollower.mockResolvedValue(false);
});

describe('Same Trip follower report', () => {
  it('a follower with a tier: 0 details, no tier, $0; still 200', async () => {
    m.isFollower.mockResolvedValue(true);
    expect((await POST(reportReq(CLAIM))).status).toBe(200);
    const data = m.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ numberOfDetail: 0, totalTripAllowance: 0 });
    expect(data.majorJobClaim).toBeUndefined();
  });

  it('a follower without a tier is zeroed, using the visit seq', async () => {
    m.isFollower.mockResolvedValue(true);
    const res = await POST(reportReq({ ...PAYLOAD, numberOfDetail: 1, totalTripAllowance: 2, visitSeq: 2 }));
    expect(res.status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ numberOfDetail: 0, totalTripAllowance: 0 });
    expect(m.isFollower).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ jobId: 'job-1', visitSeq: 2 }));
    expect(m.resolveVisitEligibility).not.toHaveBeenCalled();
  });

  it('an offline-queued follower report still lands', async () => {
    m.isFollower.mockResolvedValue(true);
    const res = await POST(reportReq({ ...PAYLOAD, clientReportId: 'offline-9', numberOfDetail: 1 }));
    expect(res.status).toBe(200);
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it('writes the history line only after commit, and accrues no incentive (I-1, M-4)', async () => {
    m.isFollower.mockResolvedValue(true);
    m.commit.mockImplementation(async () => { expect(m.zeroPay).not.toHaveBeenCalled(); });
    expect((await POST(reportReq(CLAIM))).status).toBe(200);
    expect(m.zeroPay).toHaveBeenCalledTimes(1);
    expect(m.accrueIncentiveForJob).not.toHaveBeenCalled();
  });

  it('a rolled-back follower report leaves no history line', async () => {
    m.isFollower.mockResolvedValue(true);
    m.create.mockRejectedValue(new Error('db down'));
    expect((await POST(reportReq(CLAIM))).status).toBe(500);
    expect(m.zeroPay).not.toHaveBeenCalled();
  });

  it('a follower report rebuilds the (job, CCR) claim from the remaining rows (I-3)', async () => {
    m.isFollower.mockResolvedValue(true);
    const pool = makePool();
    m.getPool.mockResolvedValue(pool);
    await POST(reportReq({ ...PAYLOAD }));
    const queries = pool.request.mock.results.length;
    expect(queries).toBeGreaterThan(0);
    const claimLookups = await Promise.all(pool.request.mock.results.map(async (r) => (r.value as { query: { mock: { calls: string[][] } } }).query.mock.calls.map((c) => c[0]).filter((q) => /FROM fc_runner_submissions/.test(q) && /SELECT TOP 1 id, approval_status/.test(q))));
    expect(claimLookups.flat().length).toBe(1);
  });

  it('a lead keeps its tier and details and accrues its incentive', async () => {
    m.resolveVisitEligibility.mockResolvedValue(LEAD);
    await POST(reportReq(CLAIM));
    expect(m.create.mock.calls[0][0].data).toMatchObject({ numberOfDetail: 3, majorJobClaim: '25', totalTripAllowance: 25 });
    expect(m.accrueIncentiveForJob).toHaveBeenCalledTimes(1);
  });

  it('column absent: untouched and no follower lookup', async () => {
    m.hasColumn.mockResolvedValue(false);
    await POST(reportReq({ ...PAYLOAD, numberOfDetail: 3, totalTripAllowance: 6 }));
    expect(m.isFollower).not.toHaveBeenCalled();
    expect(m.create.mock.calls[0][0].data).toMatchObject({ numberOfDetail: 3, totalTripAllowance: 6 });
  });
});
