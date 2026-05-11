import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  getUserFromRequest: vi.fn() as ReturnType<typeof vi.fn>,
  pushRunnerUpdate: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: {
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    Date: 'Date',
    Int: 'Int',
    Bit: 'Bit',
  },
}));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/server/events', () => ({ pushRunnerUpdate: m.pushRunnerUpdate }));

import { POST } from './route';

function makePool(rows: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rows[i++] || [] })),
      };
      return c;
    }),
  };
}

const TOKEN = 'tokenABC';
const params = Promise.resolve({ token: TOKEN });

function postReq(body: unknown, opts: { authed?: boolean } = {}) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (opts.authed !== false) headers.set('cookie', `rt_${TOKEN}=${TOKEN}`);
  return new NextRequest('http://localhost/api/runner/T/submit-breakdown', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ id: 1, email: 'ccr@x.com' });
});

describe('POST /api/runner/[token]/submit-breakdown', () => {
  it('401 when cookie missing', async () => {
    const res = await POST(postReq({}, { authed: false }), { params });
    expect(res.status).toBe(401);
  });

  it('400 on bad activationDate format', async () => {
    const res = await POST(postReq({ activationDate: '01-01-2026' }), { params });
    expect(res.status).toBe(400);
  });

  it('400 on bad activationTime format', async () => {
    const res = await POST(postReq({ activationTime: '25:99' }), { params });
    expect(res.status).toBe(400);
  });

  it('404 when token not found', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(404);
  });

  it('403 when token revoked', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: TOKEN, job_id: 'B1', job_type: 'BREAKDOWN', expires_at: null, revoked_at: new Date() }]]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(403);
  });

  it('400 when token job_type is not BREAKDOWN', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: TOKEN, job_id: 'B1', job_type: 'CLAIM', expires_at: null, revoked_at: null }]]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(400);
  });

  it('409 when duplicate breakdown submission exists', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: TOKEN, job_id: 'B1', job_type: 'BREAKDOWN', expires_at: null, revoked_at: null }],
        [{ id: 99 }], // dup hit
      ]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(409);
  });

  it('200 happy path — inserts, fires SUBMITTED event, pushes runner update', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: TOKEN, job_id: 'B1', job_type: 'BREAKDOWN', expires_at: null, revoked_at: null }],
        [], // dup miss
        [{ id: 42 }], // insert
        [], // SUBMITTED event insert
      ]),
    );
    const res = await POST(
      postReq({
        activationDate: '2026-04-30',
        activationTime: '14:30',
        vehicleNumber: 'SBA1234X',
        location: 'AYE',
      }),
      { params },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.submissionId).toBe(42);
    expect(body.data.approvalStatus).toBe('PENDING');
    expect(m.pushRunnerUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'B1', token: TOKEN, status: 'BREAKDOWN_SUBMITTED' }),
    );
  });

  it('500 when insert returns no id', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: TOKEN, job_id: 'B1', job_type: 'BREAKDOWN', expires_at: null, revoked_at: null }],
        [], // dup miss
        [], // insert returned nothing
      ]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(500);
  });
});
