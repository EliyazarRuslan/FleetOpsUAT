import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  peekRateLimit: vi.fn(),
  checkRateLimit: vi.fn(),
  resetRateLimit: vi.fn(),
  comparePassword: vi.fn(),
  signToken: vi.fn(),
  setTokenCookie: vi.fn((res: Response) => res),
  query: vi.fn(),
  request: vi.fn(),
  getPool: vi.fn(),
  recordLoginEvent: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  peekRateLimit: mocks.peekRateLimit, checkRateLimit: mocks.checkRateLimit, resetRateLimit: mocks.resetRateLimit,
}));
vi.mock('@/lib/auth', () => ({
  comparePassword: mocks.comparePassword,
  signToken: mocks.signToken,
  setTokenCookie: mocks.setTokenCookie,
}));
vi.mock('@/lib/db', () => ({
  getPool: mocks.getPool,
  sql: { VarChar: () => 'VarChar', Int: 'Int', NVarChar: () => 'NVarChar', Bit: 'Bit' },
}));
vi.mock('@/lib/login-events', () => ({
  recordLoginEvent: mocks.recordLoginEvent,
  loginContext: () => ({ ip: '10.88.0.5', host: 'fleetops-m.goldbell.com.sg', userAgent: 'ua' }),
}));

import { POST } from './route';

interface PoolChain {
  input: Mock<(...args: unknown[]) => PoolChain>;
  query: Mock<(...args: unknown[]) => Promise<{ recordset: unknown[] }>>;
}

function makePool(recordset: unknown[] = []) {
  const chain: PoolChain = {
    input: vi.fn(() => chain),
    query: vi.fn(async () => ({ recordset })),
  };
  return { request: vi.fn(() => chain) };
}

function postReq(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const activeRow = {
  id: 1, email: 'a@b.com', password_hash: 'h', status: 'active', role: 'manager', branch_id: 1,
  full_name: 'A', must_change_password: false,
  failed_login_count: 0, locked_until: null, is_locked: 0,
};

/** Text of every UPDATE the route issued, in order. */
function updatesOf(pool: ReturnType<typeof makePool>): string[] {
  return pool.request().query.mock.calls.map((c) => String(c[0]).replace(/\s+/g, ' ').trim()).filter((q) => q.startsWith('UPDATE'));
}

function lastOutcome() {
  const call = mocks.recordLoginEvent.mock.calls.at(-1)?.[0];
  return call ? { outcome: call.outcome, email: call.email, userId: call.userId, ip: call.ip } : null;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.checkRateLimit.mockResolvedValue({ allowed: true, resetIn: 0, justTripped: false });
  mocks.peekRateLimit.mockResolvedValue({ allowed: true, resetIn: 0, justTripped: false });
  mocks.comparePassword.mockResolvedValue(true);
  mocks.signToken.mockResolvedValue('signed-jwt');
});

describe('POST /api/auth/login', () => {
  it('429 when IP rate limit blocks (no DB call)', async () => {
    mocks.peekRateLimit.mockResolvedValueOnce({ allowed: false, resetIn: 30_000, justTripped: false });
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(mocks.getPool).not.toHaveBeenCalled();
    expect(mocks.recordLoginEvent).not.toHaveBeenCalled();
  });

  it('logs rate_limited once, on the failure that fills a bucket', async () => {
    mocks.getPool.mockResolvedValue(makePool([]));
    mocks.checkRateLimit
      .mockResolvedValueOnce({ allowed: true, remaining: 0, resetIn: 0, justTripped: false })
      .mockResolvedValueOnce({ allowed: true, remaining: 3, resetIn: 0, justTripped: false });
    expect((await POST(postReq({ email: 'a@b.com', password: 'pw' }))).status).toBe(401);
    const outcomes = mocks.recordLoginEvent.mock.calls.map(([e]) => [e.outcome, e.email]);
    expect(outcomes).toEqual([['rate_limited', null], ['unknown_user', 'a@b.com']]);
  });

  it('never logs or counts refused requests', async () => {
    mocks.peekRateLimit.mockResolvedValue({ allowed: false, resetIn: 30_000, justTripped: false });
    for (let i = 0; i < 2; i++) {
      expect((await POST(postReq({ email: 'a@b.com', password: 'pw' }))).status).toBe(429);
    }
    expect(mocks.recordLoginEvent).not.toHaveBeenCalled();
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
  });

  it('400 on malformed JSON body', async () => {
    const res = await POST(postReq('not-json{'));
    expect(res.status).toBe(400);
  });

  it('400 on missing email', async () => {
    const res = await POST(postReq({ password: 'pw' }));
    expect(res.status).toBe(400);
  });

  it('400 on missing password', async () => {
    const res = await POST(postReq({ email: 'a@b.com' }));
    expect(res.status).toBe(400);
  });

  it('400 on malformed email', async () => {
    const res = await POST(postReq({ email: 'not-email', password: 'pw' }));
    expect(res.status).toBe(400);
  });

  it('429 when email rate limit blocks (after IP passes)', async () => {
    mocks.peekRateLimit
      .mockResolvedValueOnce({ allowed: true, resetIn: 0, justTripped: false })
      .mockResolvedValueOnce({ allowed: false, resetIn: 60_000, justTripped: false });
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(mocks.recordLoginEvent).not.toHaveBeenCalled();
  });

  it('401 when user not found (still calls comparePassword for timing)', async () => {
    mocks.getPool.mockResolvedValue(makePool([]));
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(401);
    expect(mocks.comparePassword).toHaveBeenCalled();
    expect(lastOutcome()).toEqual({ outcome: 'unknown_user', email: 'a@b.com', userId: null, ip: '10.88.0.5' });
  });

  it('403 when account status is not active', async () => {
    mocks.getPool.mockResolvedValue(
      makePool([{ ...activeRow, status: 'disabled' }]),
    );
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(403);
    expect(lastOutcome()?.outcome).toBe('disabled');
  });

  it('401 when password mismatch', async () => {
    mocks.getPool.mockResolvedValue(
      makePool([{ ...activeRow }]),
    );
    mocks.comparePassword.mockResolvedValueOnce(false);
    const res = await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    expect(lastOutcome()).toEqual({ outcome: 'bad_password', email: 'a@b.com', userId: 1, ip: '10.88.0.5' });
  });

  it('200 happy path — signs token, sets cookie, returns user', async () => {
    mocks.getPool.mockResolvedValue(
      makePool([{ ...activeRow, id: 7, branch_id: 2, full_name: 'A B' }]),
    );
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(200);
    expect(mocks.signToken).toHaveBeenCalledWith({ userId: 7, email: 'a@b.com', role: 'manager', roles: ['manager'], branchId: 2 });
    expect(mocks.setTokenCookie).toHaveBeenCalled();
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.id).toBe(7);
    expect(body.data).not.toHaveProperty('password_hash');
    expect(lastOutcome()).toEqual({ outcome: 'success', email: 'a@b.com', userId: 7, ip: '10.88.0.5' });
  });

  it('rate-limit key uses lowercased email', async () => {
    mocks.getPool.mockResolvedValue(makePool([]));
    await POST(postReq({ email: 'A@B.COM', password: 'pw' }));
    const calls = mocks.checkRateLimit.mock.calls.map((c) => c[0]);
    expect(calls).toContain('login:fail:email:a@b.com');
  });

  it('locked account → 401 generic body, timing compare still runs, no counter write', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 5, locked_until: '2026-09-08T10:05:00', is_locked: 1 }]);
    mocks.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('Invalid email or password');
    expect(mocks.comparePassword).toHaveBeenCalled();
    expect(updatesOf(pool)).toHaveLength(0);
    expect(lastOutcome()?.outcome).toBe('locked');
  });

  it('bad password increments failed_login_count and applies the backoff lock', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 4 }]);
    mocks.getPool.mockResolvedValue(pool);
    mocks.comparePassword.mockResolvedValueOnce(false);
    const res = await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    expect(updatesOf(pool)[0]).toContain('failed_login_count = @count');
    const inputs = pool.request().input.mock.calls.map((c) => [c[0], c[2]]);
    expect(inputs).toContainEqual(['count', 5]);
    expect(inputs).toContainEqual(['lockSeconds', 60]);
    expect(inputs).toContainEqual(['permanent', 0]);
  });

  it('15th failure writes the permanent lock', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 14 }]);
    mocks.getPool.mockResolvedValue(pool);
    mocks.comparePassword.mockResolvedValueOnce(false);
    await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    const inputs = pool.request().input.mock.calls.map((c) => [c[0], c[2]]);
    expect(inputs).toContainEqual(['permanent', 1]);
  });

  it('successful login resets failed_login_count and locked_until', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 3 }]);
    mocks.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(200);
    expect(updatesOf(pool)[0]).toContain('failed_login_count = 0, locked_until = NULL');
  });

  it('counter UPDATE failure still returns 401 (fail-open on the counter, closed on auth)', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 1 }]);
    pool.request().query
      .mockResolvedValueOnce({ recordset: [{ ...activeRow, failed_login_count: 1 }] })
      .mockRejectedValueOnce(new Error('db down'));
    mocks.getPool.mockResolvedValue(pool);
    mocks.comparePassword.mockResolvedValueOnce(false);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    expect(err).toHaveBeenCalledWith('[auth login] failed-attempt stamp failed:', expect.any(Error));
    err.mockRestore();
  });

  it('a stale locked_until with is_locked 0 proceeds as a normal login', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 6, locked_until: '2026-09-01T00:00:00', is_locked: 0 }]);
    mocks.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(200);
    expect(updatesOf(pool)[0]).toContain('failed_login_count = 0, locked_until = NULL');
  });

  it('400 validation failures record no login event', async () => {
    await POST(postReq({ email: 'not-email', password: 'pw' }));
    expect(mocks.recordLoginEvent).not.toHaveBeenCalled();
  });
});
