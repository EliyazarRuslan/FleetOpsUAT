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
}));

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

const mk = vi.hoisted(() => ({
  gate: vi.fn(),
  mileageError: vi.fn(),
  writeMileage: vi.fn(),
}));
vi.mock('@/server/recoveries/recoveryStartGate', () => ({ callerMayStartRecoveryJob: mk.gate }));
vi.mock('@/server/recoveries/recoveryMileage', () => ({
  recoveryMileageError: mk.mileageError,
  writeRecoveryMileage: mk.writeMileage,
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
});

beforeEach(() => {
  mk.gate.mockResolvedValue({ isRecoveryLane: true, allowed: true });
  mk.mileageError.mockResolvedValue(null);
  mk.writeMileage.mockResolvedValue(undefined);
});

describe('POST /api/mobile/detailing-reports — recovery-lane Current Mileage', () => {
  it('400 MILEAGE_BELOW_SERVICE when the typed reading is below the last servicing mileage; no report, no write', async () => {
    mk.mileageError.mockResolvedValue({ error: 'Current mileage cannot be less than the last servicing mileage (120,000 km)', floorKm: 120000 });
    const res = await POST(reportReq({ ...PAYLOAD, currentMileage: 100000 }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ success: false, code: 'MILEAGE_BELOW_SERVICE', error: 'Current mileage cannot be less than the last servicing mileage (120,000 km)', floorKm: 120000, currentMileage: 100000 });
    expect(mk.mileageError).toHaveBeenCalledWith(expect.anything(), 'job-1', 100000);
    expect(m.create).not.toHaveBeenCalled();
    expect(mk.writeMileage).not.toHaveBeenCalled();
  });

  it('files the report and writes an accepted reading', async () => {
    expect((await POST(reportReq({ ...PAYLOAD, currentMileage: 125000 }))).status).toBe(200);
    expect(m.create).toHaveBeenCalledOnce();
    expect(mk.writeMileage).toHaveBeenCalledWith(expect.anything(), 'job-1', 125000, 'Ravi Kumar');
  });

  it('a rejected attempt is not recorded, so the corrected resubmit under the SAME clientReportId files (not deduped)', async () => {
    // Stateful store: findDetailingReport sees only what createDetailingReport recorded.
    const filed = new Map<string, { id: string; detailingJobId: string }>();
    m.findFirst.mockImplementation(async ({ clientId }: { clientId: string }) => filed.get(clientId) ?? null);
    m.create.mockImplementation(async (input: { data: { clientReportId: string } }) => {
      filed.set(input.data.clientReportId,{ id: 'rep-1', detailingJobId: 'job-1' });
      return { id: 'rep-1' };
    });
    mk.mileageError.mockImplementation(async (_db: unknown, _job: string, km: number) =>
      km < 120000 ? { error: 'below', floorKm: 120000 } : null,
    );

    const rejected = await POST(reportReq({ ...PAYLOAD, currentMileage: 100000 }));
    expect(rejected.status).toBe(400);
    expect(filed.size).toBe(0);

    const corrected = await POST(reportReq({ ...PAYLOAD, currentMileage: 125000 }));
    expect(corrected.status).toBe(200);
    const body = await corrected.json();
    expect(body.data.deduped).toBeUndefined();
    expect(m.create).toHaveBeenCalledOnce();
    expect(mk.writeMileage).toHaveBeenCalledWith(expect.anything(), 'job-1', 125000, 'Ravi Kumar');
  });

  it('ignores a reading on any other lane (no check, no write)', async () => {
    mk.gate.mockResolvedValue({ isRecoveryLane: false, allowed: true });
    expect((await POST(reportReq({ ...PAYLOAD, currentMileage: 100 }))).status).toBe(200);
    expect(mk.mileageError).not.toHaveBeenCalled();
    expect(mk.writeMileage).not.toHaveBeenCalled();
  });
});
