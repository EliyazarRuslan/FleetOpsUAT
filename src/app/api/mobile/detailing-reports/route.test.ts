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
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: {
    NVarChar: Object.assign((n: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int',
    Decimal: (p: number, s: number) => `Decimal(${p},${s})`,
  },
}));
vi.mock('@/server/db', () => ({
  db: {
    detailingReport: { findFirst: m.findFirst, create: m.create },
    mobileDispatch: { updateMany: m.updateMany },
  },
}));
vi.mock('@/server/mobile/completionLock', () => ({
  getDetailingLock: m.getDetailingLock,
}));
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: m.accrueIncentiveForJob }));
vi.mock('@/server/geocode', () => ({ recordGeocodedPing: m.recordGeocodedPing }));
vi.mock('@/server/detailingPhotos', () => ({
  mergeDetailingJobPhotoUrls: vi.fn(),
  appendVisitPhotos: vi.fn(),
}));

import { POST } from './route';

/** Pool that answers every SELECT with `rows` (empty recordset by default). */
function makePool(rows: Record<string, unknown>[] = []) {
  return {
    request: vi.fn(() => {
      const c: Record<string, unknown> = {};
      c.input = vi.fn(() => c);
      c.query = vi.fn(async () => ({ recordset: rows, rowsAffected: [1] }));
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
  m.getMobileUserFromRequest.mockResolvedValue({
    id: 'mu-1',
    email: 'ravi@goldbellcorp.com',
    fullName: 'Ravi Kumar',
  });
  m.getDetailingLock.mockResolvedValue({ locked: false });
  m.findFirst.mockResolvedValue(null);
  m.create.mockResolvedValue({ id: 'rep-1' });
  m.updateMany.mockResolvedValue({ count: 1 });
  m.accrueIncentiveForJob.mockResolvedValue(undefined);
  m.getPool.mockResolvedValue(makePool());
});

describe('POST /api/mobile/detailing-reports', () => {
  it('401 unauthenticated', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    expect((await POST(reportReq(PAYLOAD))).status).toBe(401);
  });

  it('accepts a first submit on an open job', async () => {
    const res = await POST(reportReq(PAYLOAD));
    expect(res.status).toBe(200);
    expect(m.create).toHaveBeenCalledOnce();
  });

  it('409s a fresh submit against an already-completed job', async () => {
    m.getDetailingLock.mockResolvedValueOnce({
      locked: true,
      reason: 'This job is already completed. Ask the CCE to reopen it before making any changes.',
    });

    const res = await POST(reportReq({ ...PAYLOAD, clientReportId: 'crid-new' }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('already completed');
    expect(m.create).not.toHaveBeenCalled();
  });

  it('409s a fresh submit once this CCR has completed their own scope', async () => {
    m.getDetailingLock.mockResolvedValueOnce({
      locked: true,
      reason: 'You have already completed your part of this job. Ask the CCE to reopen it before making any changes.',
    });
    const res = await POST(reportReq({ ...PAYLOAD, clientReportId: 'crid-new' }));
    expect(res.status).toBe(409);
    expect(m.create).not.toHaveBeenCalled();
  });

  // The offline-critical case: the completion the guard sees was caused by the
  // very submit being replayed, so dedupe has to win over the 409.
  it('still returns the original success for an idempotent replay of an accepted report', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'rep-1' });
    m.getPool.mockResolvedValue(makePool([{ status: 'COMPLETED' }]));
    m.getDetailingLock.mockResolvedValue({
      locked: true,
      reason: 'This job is already completed. Ask the CCE to reopen it before making any changes.',
    });

    const res = await POST(reportReq(PAYLOAD));

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toMatchObject({ id: 'rep-1', deduped: true, jobCompleted: true });
    expect(m.create).not.toHaveBeenCalled();
    // Dedupe short-circuits ahead of the guard — it is never consulted.
    expect(m.getDetailingLock).not.toHaveBeenCalled();
  });

  describe('overtime', () => {
    it('accepts a submit with no overtime and stores no overtime columns', async () => {
      const res = await POST(reportReq(PAYLOAD));
      expect(res.status).toBe(200);
      expect(m.create.mock.calls[0][0].data).not.toHaveProperty('overtimeStart');
      expect(m.create.mock.calls[0][0].data).not.toHaveProperty('overtimeHours');
    });

    it('derives the hours server-side rather than trusting the device', async () => {
      const res = await POST(
        reportReq({
          ...PAYLOAD,
          overtimeStart: '17:30',
          overtimeEnd: '20:00',
          overtimeReason: 'Workshop released the vehicle late',
        }),
      );
      expect(res.status).toBe(200);
      expect(m.create.mock.calls[0][0].data).toMatchObject({
        overtimeStart: '17:30',
        overtimeEnd: '20:00',
        overtimeHours: 2.5,
        overtimeReason: 'Workshop released the vehicle late',
      });
    });

    it('wraps a past-midnight window', async () => {
      await POST(reportReq({ ...PAYLOAD, overtimeStart: '22:00', overtimeEnd: '01:15' }));
      expect(m.create.mock.calls[0][0].data).toMatchObject({ overtimeHours: 3.3 });
    });

    it('400s a start time without an end time', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, overtimeStart: '17:30' }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('both the overtime start and end');
      expect(m.create).not.toHaveBeenCalled();
    });

    it('400s an end time without a start time', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, overtimeEnd: '20:00' }));
      expect(res.status).toBe(400);
      expect(m.create).not.toHaveBeenCalled();
    });

    it('400s a malformed clock value', async () => {
      const res = await POST(
        reportReq({ ...PAYLOAD, overtimeStart: '7:30pm', overtimeEnd: '20:00' }),
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('HH:mm');
      expect(m.create).not.toHaveBeenCalled();
    });

    it('400s a reason past the column width', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, overtimeReason: 'x'.repeat(201) }));
      expect(res.status).toBe(400);
      expect(m.create).not.toHaveBeenCalled();
    });
  });

  it('replays a scope-only completion as still-open so the CCR sees the same outcome', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'rep-2' });
    m.getPool.mockResolvedValue(makePool([{ status: 'IN_PROGRESS' }]));

    const res = await POST(reportReq(PAYLOAD));

    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      deduped: true,
      jobCompleted: false,
      scopeCompleted: true,
    });
  });
});
