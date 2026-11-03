import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  getDetailingLock: vi.fn(),
  mergeDetailingJobPhotoUrls: vi.fn(),
  appendVisitPhotos: vi.fn(),
  recordGeocodedPing: vi.fn(),
  autoTagAfterSave: vi.fn(async () => {}),
}));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: { NVarChar: Object.assign((n: number) => `NVarChar(${n})`, { MAX: 'MAX' }) },
}));
vi.mock('@/server/mobile/completionLock', () => ({
  getDetailingLock: m.getDetailingLock,
}));
vi.mock('@/server/detailingPhotos', () => ({
  mergeDetailingJobPhotoUrls: m.mergeDetailingJobPhotoUrls,
  appendVisitPhotos: m.appendVisitPhotos,
}));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTagAfterSave }));
vi.mock('@/server/geocode', () => ({ recordGeocodedPing: m.recordGeocodedPing }));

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

import { POST } from './route';

/** Pool whose UPDATE reports `rowsAffected` rows touched. */
function makePool(rowsAffected = 1) {
  const query = vi.fn(async () => ({ rowsAffected: [rowsAffected], recordset: [] }));
  return {
    query,
    pool: {
      request: vi.fn(() => {
        const c: Record<string, unknown> = {};
        c.input = vi.fn(() => c);
        c.query = query;
        return c;
      }),
    },
  };
}

function saveReq(body: unknown) {
  return new NextRequest('http://localhost/api/mobile/assignments/job-1/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'job-1' });

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({
    id: 'mu-1',
    email: 'ravi@goldbellcorp.com',
    fullName: 'Ravi Kumar',
  });
  m.getDetailingLock.mockResolvedValue({ locked: false });
});

beforeEach(() => {
  mk.gate.mockResolvedValue({ isRecoveryLane: true, allowed: true });
  mk.mileageError.mockResolvedValue(null);
  mk.writeMileage.mockResolvedValue(undefined);
});

describe('POST /api/mobile/assignments/[id]/save — recovery-lane Current Mileage', () => {
  it('400 MILEAGE_BELOW_SERVICE when the typed reading is below the last servicing mileage; nothing is written', async () => {
    const pool = makePool();
    m.getPool.mockResolvedValue(pool.pool);
    mk.mileageError.mockResolvedValue({ error: 'Current mileage cannot be less than the last servicing mileage (120,000 km)', floorKm: 120000 });
    const res = await POST(saveReq({ currentMileage: 100000 }), { params });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ success: false, code: 'MILEAGE_BELOW_SERVICE', error: 'Current mileage cannot be less than the last servicing mileage (120,000 km)', floorKm: 120000, currentMileage: 100000 });
    expect(mk.mileageError).toHaveBeenCalledWith(pool.pool, 'job-1', 100000);
    expect(mk.writeMileage).not.toHaveBeenCalled();
  });

  it('writes an accepted reading as the job\'s current mileage, by the caller', async () => {
    const pool = makePool();
    m.getPool.mockResolvedValue(pool.pool);
    expect((await POST(saveReq({ currentMileage: 125000 }), { params })).status).toBe(200);
    expect(mk.writeMileage).toHaveBeenCalledWith(pool.pool, 'job-1', 125000, 'Ravi Kumar');
  });

  it('ignores a reading on any other lane (no check, no write)', async () => {
    m.getPool.mockResolvedValue(makePool().pool);
    mk.gate.mockResolvedValue({ isRecoveryLane: false, allowed: true });
    expect((await POST(saveReq({ currentMileage: 100 }), { params })).status).toBe(200);
    expect(mk.mileageError).not.toHaveBeenCalled();
    expect(mk.writeMileage).not.toHaveBeenCalled();
  });

  it('400 for an out-of-range reading before any lookup', async () => {
    m.getPool.mockResolvedValue(makePool().pool);
    expect((await POST(saveReq({ currentMileage: 0 }), { params })).status).toBe(400);
    expect(mk.mileageError).not.toHaveBeenCalled();
  });
});
