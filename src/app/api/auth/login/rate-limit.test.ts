import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const ip = '192.0.2.5';
const email = 'driver@example.com';
const other = 'other@example.com';
const comparePassword = vi.fn(async (password: string) => password === 'correct');
const recordLoginEvent = vi.fn();
const findUnique = vi.fn();
const getLinkedWebAccount = vi.fn();
const query = vi.fn();

vi.mock('bcryptjs', () => ({ default: { hashSync: () => 'dummy' } }));
vi.mock('@/lib/auth', () => ({
  comparePassword, signToken: async () => 'token', setTokenCookie: (res: Response) => res,
}));
vi.mock('@/lib/mobile-auth', () => ({ comparePassword, signMobileToken: async () => 'token' }));
vi.mock('@/lib/login-events', () => ({ loginContext: () => ({ ip }), recordLoginEvent }));
vi.mock('@/lib/db', () => ({
  sql: { VarChar: () => 'text', Int: 'int', Bit: 'bit' },
  getPool: async () => ({ request: () => ({ input() { return this; }, query }) }),
}));
vi.mock('@/server/db', () => ({ db: { mobileUser: { findUnique, update: async () => ({}) } } }));
vi.mock('@/server/sessionAccount', () => ({ getLinkedWebAccount, currentMobileRole: () => 'FIELD_OFFICER' }));

async function expectBlocked(res: Response, error: string) {
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ success: false, error });
  expect(res.headers.get('Retry-After')).toBe('900');
}

describe.each(['login', 'mobile-login'])('%s failure limits', (prefix) => {
  let post: typeof import('./route').POST;
  let peek: typeof import('@/lib/rate-limit').peekRateLimit;

  beforeEach(async () => {
    // Each case gets a fresh in-memory limiter, including all per-email counters.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.resetModules();
    vi.resetAllMocks();
    post = prefix === 'login' ? (await import('./route')).POST : (await import('@/app/api/mobile/auth/login/route')).POST;
    peek = (await import('@/lib/rate-limit')).peekRateLimit;
    query.mockResolvedValue({ recordset: [{ id: 1, email, status: 'active', role: 'manager', password_hash: 'hash' }] });
    findUnique.mockResolvedValue({ id: 'm1', email, active: true, passwordHash: 'hash' });
    getLinkedWebAccount.mockResolvedValue(null);
  });

  afterEach(() => { vi.useRealTimers(); });

  function login(address = email, password = 'correct') {
    return post(new NextRequest('https://fleet.example/login', {
      method: 'POST', headers: { 'x-forwarded-for': ip },
      body: JSON.stringify({ email: address, password }),
    }));
  }

  // Logged once, by the failure that fills the bucket; blocked requests log nothing.
  const rateLimitedEvents = () =>
    vi.mocked(recordLoginEvent).mock.calls.map(([e]) => e).filter((e) => e.outcome === 'rate_limited');

  async function expectCounts(ipFailures: number, emailFailures: number) {
    const windowMs = 15 * 60 * 1000;
    expect((await peek(`${prefix}:fail:ip:${ip}`, { max: 30, windowMs })).remaining).toBe(30 - ipFailures);
    expect((await peek(`${prefix}:fail:email:${email}`, { max: 5, windowMs })).remaining).toBe(5 - emailFailures);
  }

  it('allows ten consecutive successful logins on one IP', async () => {
    for (let i = 0; i < 10; i++) expect((await login()).status).toBe(200);
    await expectCounts(0, 0);
  });

  it('blocks even correct credentials after 30 failures across accounts on one IP', async () => {
    for (let i = 0; i < 30; i++) expect((await login(`user${i}@example.com`, 'wrong')).status).toBe(401);
    await expectBlocked(await login(email, 'wrong'), 'Too many login attempts. Try again later.');
    await expectBlocked(await login(), 'Too many login attempts. Try again later.');
    expect(comparePassword).toHaveBeenCalledTimes(30);
    if (prefix === 'login') expect(rateLimitedEvents()).toEqual([expect.objectContaining({ email: null })]);
  });

  it('blocks only the normalized email after five failures', async () => {
    for (let i = 0; i < 5; i++) expect((await login(email.toUpperCase(), 'wrong')).status).toBe(401);
    await expectBlocked(await login(), 'Too many login attempts for this account. Try again later.');
    expect(comparePassword).toHaveBeenCalledTimes(5);
    if (prefix === 'login') expect(rateLimitedEvents()).toEqual([expect.objectContaining({ email })]);
    expect((await login(other)).status).toBe(200);
    await expectCounts(5, 5);
  });

  it('resets only email failures on success between two sets of four failures', async () => {
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) expect((await login(email, 'wrong')).status).toBe(401);
      expect((await login()).status).toBe(200);
    }
    await expectCounts(8, 0);
  });

  it('counts invalid input against the IP only', async () => {
    expect((await login(email, '')).status).toBe(400);
    await expectCounts(1, 0);
  });

  it('counts unknown, inactive and locked accounts against both limits', async () => {
    query.mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [{ status: 'disabled' }] })
      .mockResolvedValueOnce({ recordset: [{ status: 'active', is_locked: 1 }] });
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ active: false });
    getLinkedWebAccount.mockResolvedValueOnce({ status: 'active', locked_until: new Date(Date.now() + 60_000) });
    const unknown = await login();
    expect(unknown.status).toBe(401);
    expect(comparePassword).toHaveBeenCalledWith('correct', 'dummy');
    expect((await login()).status).toBe(prefix === 'login' ? 403 : 401);
    expect((await login()).status).toBe(401);
    await expectCounts(3, 3);
  });
});
