import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class EarlyJobError extends Error {
    constructor(message: string, public status: number) { super(message); }
  }
  return { EarlyJobError, getMobileUserFromRequest: vi.fn(), departVisit: vi.fn() };
});

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/claims/earlyJobDepart', () => ({ departVisit: m.departVisit }));
vi.mock('@/server/claims/earlyJobCap', () => ({ EarlyJobError: m.EarlyJobError }));

import { POST } from './route';

const req = (body: unknown) => new NextRequest('http://localhost/api/mobile/assignments/job-1/depart', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const params = Promise.resolve({ id: 'job-1' });

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad Rizal' });
});

describe('POST /api/mobile/assignments/[id]/depart', () => {
  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req({}), { params })).status).toBe(401);
  });

  it('records the Depart with the queued tap time', async () => {
    m.departVisit.mockResolvedValue({ departedAt: 'x', state: 'ON_TIME', outcome: 'ON_TIME', capReached: false });
    const res = await POST(req({ tappedAt: '2026-10-14T00:12:00.000Z' }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.state).toBe('ON_TIME');
    expect(m.departVisit).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1', tappedAt: '2026-10-14T00:12:00.000Z',
      caller: { id: 'mu-1', email: 'ahmad@x.com', fullName: 'Ahmad Rizal' },
    }));
  });

  it('accepts an empty body (live tap)', async () => {
    m.departVisit.mockResolvedValue({ departedAt: 'x', state: 'LATE', outcome: 'LATE', capReached: false });
    expect((await POST(req({}), { params })).status).toBe(200);
    expect(m.departVisit).toHaveBeenCalledWith(expect.objectContaining({ tappedAt: null }));
  });

  it('passes the EarlyJobError status through', async () => {
    m.departVisit.mockRejectedValue(new m.EarlyJobError('Depart opens at 07:00 on the job day (2026-10-14)', 409));
    const res = await POST(req({}), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Depart opens at 07:00 on the job day (2026-10-14)');
  });

  it('400 on a malformed body', async () => {
    expect((await POST(req({ tappedAt: 42 }), { params })).status).toBe(400);
  });
});
