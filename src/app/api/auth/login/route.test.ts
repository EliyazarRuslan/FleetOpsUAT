import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  comparePassword: vi.fn(),
  signToken: vi.fn(),
  setTokenCookie: vi.fn((res: Response) => res),
  query: vi.fn(),
  request: vi.fn(),
  getPool: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: mocks.checkRateLimit }));
vi.mock('@/lib/auth', () => ({
  comparePassword: mocks.comparePassword,
  signToken: mocks.signToken,
  setTokenCookie: mocks.setTokenCookie,
}));
vi.mock('@/lib/db', () => ({
  getPool: mocks.getPool,
  sql: { VarChar: () => 'VarChar', Int: 'Int', NVarChar: () => 'NVarChar' },
}));

import { POST } from './route';

function makePool(recordset: unknown[] = []) {
  const chain = {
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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.checkRateLimit.mockResolvedValue({ allowed: true, resetIn: 0 });
  mocks.comparePassword.mockResolvedValue(true);
  mocks.signToken.mockResolvedValue('signed-jwt');
});

describe('POST /api/auth/login', () => {
  it('429 when IP rate limit blocks (no DB call)', async () => {
    mocks.checkRateLimit.mockResolvedValueOnce({ allowed: false, resetIn: 30_000 });
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(mocks.getPool).not.toHaveBeenCalled();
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
    mocks.checkRateLimit
      .mockResolvedValueOnce({ allowed: true, resetIn: 0 })
      .mockResolvedValueOnce({ allowed: false, resetIn: 60_000 });
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('401 when user not found (still calls comparePassword for timing)', async () => {
    mocks.getPool.mockResolvedValue(makePool([]));
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(401);
    expect(mocks.comparePassword).toHaveBeenCalled();
  });

  it('403 when account status is not active', async () => {
    mocks.getPool.mockResolvedValue(
      makePool([{ id: 1, email: 'a@b.com', password_hash: 'h', status: 'disabled', role: 'manager', branch_id: 1, full_name: 'A', must_change_password: false }]),
    );
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(403);
  });

  it('401 when password mismatch', async () => {
    mocks.getPool.mockResolvedValue(
      makePool([{ id: 1, email: 'a@b.com', password_hash: 'h', status: 'active', role: 'manager', branch_id: 1, full_name: 'A', must_change_password: false }]),
    );
    mocks.comparePassword.mockResolvedValueOnce(false);
    const res = await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
  });

  it('200 happy path — signs token, sets cookie, returns user', async () => {
    mocks.getPool.mockResolvedValue(
      makePool([{ id: 7, email: 'a@b.com', password_hash: 'h', status: 'active', role: 'manager', branch_id: 2, full_name: 'A B', must_change_password: false }]),
    );
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(200);
    expect(mocks.signToken).toHaveBeenCalledWith({ userId: 7, email: 'a@b.com', role: 'manager', roles: ['manager'], branchId: 2 });
    expect(mocks.setTokenCookie).toHaveBeenCalled();
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.id).toBe(7);
    expect(body.data).not.toHaveProperty('password_hash');
  });

  it('rate-limit key uses lowercased email', async () => {
    mocks.getPool.mockResolvedValue(makePool([]));
    await POST(postReq({ email: 'A@B.COM', password: 'pw' }));
    const calls = mocks.checkRateLimit.mock.calls.map((c) => c[0]);
    expect(calls).toContain('login:email:a@b.com');
  });
});
