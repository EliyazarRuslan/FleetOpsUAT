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
  closeBackToBackOnCompletion: vi.fn(),
}));

vi.mock('@/server/backToBack/close', () => ({ closeBackToBackOnCompletion: m.closeBackToBackOnCompletion }));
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
  m.closeBackToBackOnCompletion.mockResolvedValue({ kind: 'NONE' });
});

// Back-To-Back (2026-12-02) completion hook: B's job completed with A
// collected closes the ledger row (SWAP) on the report's transaction.
describe('POST /api/mobile/detailing-reports — Back-To-Back close on full completion', () => {
  it('runs once on full completion, on the submit transaction, before commit', async () => {
    const res = await POST(reportReq(PAYLOAD));
    expect(res.status).toBe(200);
    expect(m.closeBackToBackOnCompletion).toHaveBeenCalledTimes(1);
    const [executor, input] = m.closeBackToBackOnCompletion.mock.calls[0];
    expect(typeof (executor as { request: unknown }).request).toBe('function');
    expect(input).toEqual({ jobId: 'job-1', actor: { name: 'Ravi Kumar', email: 'ravi@goldbellcorp.com' }, replacementStaysOut: false });
    expect(m.closeBackToBackOnCompletion.mock.invocationCallOrder[0]).toBeLessThan(m.commit.mock.invocationCallOrder[0]);
  });

  it('passes the Submit’s "replacement stays with customer" answer (A still owed → row stays open)', async () => {
    const res = await POST(reportReq({ ...PAYLOAD, replacementStaysOut: true }));
    expect(res.status).toBe(200);
    expect(m.closeBackToBackOnCompletion.mock.calls[0][1]).toMatchObject({ jobId: 'job-1', replacementStaysOut: true });
  });

  it('does not run when the job only parks at a workshop (not a completion)', async () => {
    const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
    expect(res.status).toBe(200);
    expect(m.closeBackToBackOnCompletion).not.toHaveBeenCalled();
  });

  it('a close failure rolls the whole submit back (500, nothing committed)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.closeBackToBackOnCompletion.mockRejectedValueOnce(new Error('db down'));
    const res = await POST(reportReq(PAYLOAD));
    expect(res.status).toBe(500);
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.rollback).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
