import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  caseFindUnique: vi.fn(),
  caseUpdate: vi.fn(),
  reportFindFirst: vi.fn(),
  reportCreate: vi.fn(),
  photoUpdateMany: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: { NVarChar: (n: number) => `NVarChar(${n})`, VarChar: (n: number) => `VarChar(${n})` },
}));
vi.mock('@/server/db', () => ({
  db: {
    breakdownCase: { findUnique: m.caseFindUnique, update: m.caseUpdate },
    breakdownReport: { findFirst: m.reportFindFirst, create: m.reportCreate },
    breakdownReportPhoto: { updateMany: m.photoUpdateMany },
  },
}));

import { POST } from './route';

function makePool() {
  return {
    request: vi.fn(() => {
      const c: Record<string, unknown> = {};
      c.input = vi.fn(() => c);
      c.query = vi.fn(async () => ({ recordset: [], rowsAffected: [1] }));
      return c;
    }),
  };
}

function reportReq(body: unknown) {
  return new NextRequest('http://localhost/api/mobile/assignments/case-1/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'case-1' });

const PAYLOAD = {
  assignmentId: 'case-1',
  clientReportId: 'crid-1',
  summary: 'Flat tyre on the PIE, replaced on site.',
};

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({
    id: 'mu-1',
    email: 'ravi@goldbellcorp.com',
    fullName: 'Ravi Kumar',
  });
  m.caseFindUnique.mockResolvedValue({
    id: 'case-1',
    incidentType: 'BREAKDOWN',
    customerName: 'Acme Logistics',
    customerPhone: '+6591234567',
    location: 'PIE exit 12',
    vehicle: { vehicleNumber: 'SGP1234A', model: 'Hino 300' },
  });
  m.caseUpdate.mockResolvedValue({});
  m.reportFindFirst.mockResolvedValue(null);
  m.reportCreate.mockResolvedValue({ id: 'rep-1' });
  m.photoUpdateMany.mockResolvedValue({ count: 0 });
  m.getPool.mockResolvedValue(makePool());
});

describe('POST /api/mobile/assignments/[id]/report', () => {
  it('401 unauthenticated', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    expect((await POST(reportReq(PAYLOAD), { params })).status).toBe(401);
  });

  it('accepts the first report for a case', async () => {
    const res = await POST(reportReq(PAYLOAD), { params });
    expect(res.status).toBe(201);
    expect(m.reportCreate).toHaveBeenCalledOnce();
  });

  it('409s a second report from the same runner on the same case', async () => {
    // No clientReportId match (a fresh submit), but this runner already filed.
    m.reportFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'rep-1' });

    const res = await POST(reportReq({ ...PAYLOAD, clientReportId: 'crid-new' }), { params });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('already submitted');
    expect(m.reportCreate).not.toHaveBeenCalled();
  });

  // Offline-critical: the replay carries the clientReportId that already
  // succeeded, so it must get its original success back, not the 409.
  it('still returns the original success for an idempotent replay', async () => {
    m.reportFindFirst.mockResolvedValueOnce({ id: 'rep-1' });

    const res = await POST(reportReq(PAYLOAD), { params });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toMatchObject({ id: 'rep-1', deduped: true });
    expect(m.reportCreate).not.toHaveBeenCalled();
    // The replay still reconciles photos that raced ahead of the report.
    expect(m.photoUpdateMany).toHaveBeenCalled();
  });

  describe('overtime (inside the rich `notes` payload)', () => {
    const withNotes = (rich: Record<string, unknown>) => ({
      ...PAYLOAD,
      notes: JSON.stringify({ assignmentId: 'case-1', ...rich }),
    });

    it('stores no overtime columns when none was declared', async () => {
      await POST(reportReq(withNotes({ remarks: 'Towed to Sin Ming' })), { params });
      expect(m.reportCreate.mock.calls[0][0].data).not.toHaveProperty('overtimeHours');
    });

    it('derives the hours server-side from the declared window', async () => {
      const res = await POST(
        reportReq(
          withNotes({
            overtimeStart: '18:00',
            overtimeEnd: '21:30',
            overtimeReason: 'Waited for the tow vendor',
          }),
        ),
        { params },
      );
      expect(res.status).toBe(201);
      expect(m.reportCreate.mock.calls[0][0].data).toMatchObject({
        overtimeStart: '18:00',
        overtimeEnd: '21:30',
        overtimeHours: 3.5,
        overtimeReason: 'Waited for the tow vendor',
      });
    });

    it('400s half an overtime pair instead of silently dropping it', async () => {
      const res = await POST(reportReq(withNotes({ overtimeStart: '18:00' })), { params });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('both the overtime start and end');
      expect(m.reportCreate).not.toHaveBeenCalled();
    });

    it('400s a malformed clock value', async () => {
      const res = await POST(
        reportReq(withNotes({ overtimeStart: '18:00', overtimeEnd: '25:00' })),
        { params },
      );
      expect(res.status).toBe(400);
      expect(m.reportCreate).not.toHaveBeenCalled();
    });
  });

  it('404s an unknown case', async () => {
    m.caseFindUnique.mockResolvedValueOnce(null);
    expect((await POST(reportReq(PAYLOAD), { params })).status).toBe(404);
  });
});

it('rejects markup in rich-form location instead of completing with silently discarded form data', async () => {
  const res = await POST(reportReq({ ...PAYLOAD, notes: JSON.stringify({ location: '<script>alert(0)</script>' }) }), { params });
  expect(res.status).toBe(400);
  expect(m.reportCreate).not.toHaveBeenCalled();
  expect(m.caseUpdate).not.toHaveBeenCalled();
});
