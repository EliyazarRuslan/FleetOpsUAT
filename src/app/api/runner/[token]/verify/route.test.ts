import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  bcryptCompare: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int' },
}));

vi.mock('bcryptjs', () => ({
  default: { compare: m.bcryptCompare },
  compare: m.bcryptCompare,
}));

import { POST } from './route';

function makePool(rows: unknown[][]) {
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

function postReq(body: unknown) {
  return new NextRequest('http://localhost/api/runner/T/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ token: 'tokenABC' });

beforeEach(() => {
  vi.clearAllMocks();
  m.bcryptCompare.mockResolvedValue(true);
});

describe('POST /api/runner/[token]/verify', () => {
  it('400 when PIN not 4 digits', async () => {
    const res = await POST(postReq({ pin: '12' }), { params });
    expect(res.status).toBe(400);
  });

  it('404 when token not found', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    const res = await POST(postReq({ pin: '1234' }), { params });
    expect(res.status).toBe(404);
  });

  it('403 when token revoked', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: 't', pin_hash: 'h', expires_at: null, revoked_at: new Date() }]]),
    );
    const res = await POST(postReq({ pin: '1234' }), { params });
    expect(res.status).toBe(403);
  });

  it('403 when token expired', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: 't', pin_hash: 'h', expires_at: new Date(Date.now() - 1000), revoked_at: null }]]),
    );
    const res = await POST(postReq({ pin: '1234' }), { params });
    expect(res.status).toBe(403);
  });

  it('400 when PIN mismatch on legacy token', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: 't', pin_hash: 'h', expires_at: null, revoked_at: null }]]),
    );
    m.bcryptCompare.mockResolvedValueOnce(false);
    const res = await POST(postReq({ pin: '0000' }), { params });
    expect(res.status).toBe(400);
  });

  it('401 PIN_REQUIRED when legacy token (pin_hash set) and no PIN supplied', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ token: 't', pin_hash: 'h', expires_at: null, revoked_at: null }]]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('PIN_REQUIRED');
    expect(body.success).toBe(false);
    expect(m.bcryptCompare).not.toHaveBeenCalled();
  });

  it('200 legacy token with correct PIN still verifies (backward compatible)', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: 'tokenABC', pin_hash: 'h', expires_at: null, revoked_at: null }],
        [], // VERIFIED log insert
      ]),
    );
    const res = await POST(postReq({ pin: '1234' }), { params });
    expect(res.status).toBe(200);
    expect(m.bcryptCompare).toHaveBeenCalledWith('1234', 'h');
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('rt_tokenABC=tokenABC');
  });

  it('200 when pin_hash is NULL — verifies without PIN and sets cookie', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: 'tokenABC', pin_hash: null, expires_at: null, revoked_at: null }],
        [], // VERIFIED log insert
      ]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(200);
    expect(m.bcryptCompare).not.toHaveBeenCalled();
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('rt_tokenABC=tokenABC');
    expect(setCookie).toContain('Path=/api/runner/tokenABC');
    expect(setCookie).toContain('HttpOnly');
  });

  it('200 when pin_hash is empty string — verifies without PIN', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: 'tokenABC', pin_hash: '', expires_at: null, revoked_at: null }],
        [], // VERIFIED log insert
      ]),
    );
    const res = await POST(postReq({}), { params });
    expect(res.status).toBe(200);
    expect(m.bcryptCompare).not.toHaveBeenCalled();
  });

  it('200 when pin_hash is NULL even if a PIN is supplied (token-only)', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: 'tokenABC', pin_hash: null, expires_at: null, revoked_at: null }],
        [], // VERIFIED log insert
      ]),
    );
    const res = await POST(postReq({ pin: '9999' }), { params });
    expect(res.status).toBe(200);
    expect(m.bcryptCompare).not.toHaveBeenCalled();
  });

  it('200 happy path — sets rt_<token> cookie scoped to runner subtree', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [{ token: 'tokenABC', pin_hash: 'h', expires_at: null, revoked_at: null }],
        [], // VERIFIED log insert
      ]),
    );
    const res = await POST(postReq({ pin: '1234' }), { params });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('rt_tokenABC=tokenABC');
    expect(setCookie).toContain('Path=/api/runner/tokenABC');
    expect(setCookie).toContain('HttpOnly');
  });

  it.skip('SECURITY GAP: route does not call checkRateLimit. Brute-force exposed for 4-digit PIN. Add rate limiter to verify route.', () => {});
});
