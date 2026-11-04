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

describe('POST /api/mobile/assignments/[id]/save', () => {
  it('401 unauthenticated', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    const res = await POST(saveReq({ remarks: 'x' }), { params });
    expect(res.status).toBe(401);
  });

  it('saves an open job', async () => {
    const { pool, query } = makePool();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(saveReq({ remarks: 'halfway done' }), { params });
    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalled();
  });

  it('writes Action Taken to the job, and NULL (not empty text) when the field is blank', async () => {
    const seen: Record<string, unknown>[] = [];
    const pool = {
      request: vi.fn(() => {
        const inputs: Record<string, unknown> = {};
        const c: Record<string, unknown> = {};
        c.input = vi.fn((name: string, _t: unknown, v: unknown) => { inputs[name] = v; return c; });
        c.query = vi.fn(async (q: string) => { seen.push({ q, ...inputs }); return { rowsAffected: [1], recordset: [] }; });
        return c;
      }),
    };
    m.getPool.mockResolvedValue(pool);
    expect((await POST(saveReq({ remarks: 'r', actionTaken: 'Towed to HQ' }), { params })).status).toBe(200);
    expect((await POST(saveReq({ remarks: 'r', actionTaken: '   ' }), { params })).status).toBe(200);
    const updates = seen.filter((c) => /action_taken = @actionTaken/.test(String(c.q)));
    expect(updates).toHaveLength(2);
    expect(updates[0].actionTaken).toBe('Towed to HQ');
    expect(updates[1].actionTaken).toBeNull();
  });

  it('409s a write against a completed job instead of updating it', async () => {
    const { pool, query } = makePool();
    m.getPool.mockResolvedValue(pool);
    m.getDetailingLock.mockResolvedValueOnce({
      locked: true,
      reason: 'This job is already completed. Ask the CCE to reopen it before making any changes.',
    });

    const res = await POST(saveReq({ remarks: 'late edit' }), { params });

    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toContain('already completed');
    // The guard runs before any write — nothing reached the job row.
    expect(query).not.toHaveBeenCalled();
  });

  it('409s a write once this CCR has completed their own scope', async () => {
    const { pool, query } = makePool();
    m.getPool.mockResolvedValue(pool);
    m.getDetailingLock.mockResolvedValueOnce({
      locked: true,
      reason: 'You have already completed your part of this job. Ask the CCE to reopen it before making any changes.',
    });

    const res = await POST(saveReq({ remarks: 'late edit' }), { params });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('already completed your part');
    expect(query).not.toHaveBeenCalled();
  });

  it('404s an unknown job', async () => {
    m.getPool.mockResolvedValue(makePool().pool);
    m.getDetailingLock.mockResolvedValueOnce('NOT_FOUND');
    const res = await POST(saveReq({ remarks: 'x' }), { params });
    expect(res.status).toBe(404);
  });
});

describe('POST /api/mobile/assignments/[id]/save - Early Job auto-tag', () => {
  it.each([{ startTime: '08:45' }, { timeSlot: '0930' }])('runs when %o is saved', async (body) => {
    m.getPool.mockResolvedValue(makePool().pool);
    expect((await POST(saveReq(body), { params })).status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith('job-1', { userId: null, email: 'ravi@goldbellcorp.com', name: 'Ravi Kumar' });
  });

  it('skips unrelated saves', async () => {
    m.getPool.mockResolvedValue(makePool().pool);
    await POST(saveReq({ remarks: 'call first' }), { params });
    expect(m.autoTagAfterSave).not.toHaveBeenCalled();
  });
});

it.each(['addressOfDetail', 'jobPic'])('rejects markup in saved %s before touching persistence', async (field) => {
  const res = await POST(saveReq({ [field]: '<img src=x onerror=alert(1)>' }), { params });
  expect(res.status).toBe(400);
  expect(m.getPool).not.toHaveBeenCalled();
});
