import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  compare: vi.fn(),
  find: vi.fn(),
  fail: vi.fn(),
  success: vi.fn(),
  rate: vi.fn(),
  peek: vi.fn(),
  reset: vi.fn(),
  audit: vi.fn(),
  sign: vi.fn(),
}));

vi.mock('bcryptjs', () => ({ default: { compare: m.compare } }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(async () => ({ request: () => ({}) })), getReadPool: vi.fn(), sql: {} }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate, peekRateLimit: m.peek, resetRateLimit: m.reset }));
vi.mock('@/server/audit', () => ({ logAudit: m.audit }));
vi.mock('@/server/vendorPortal/users', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/users')>()),
  findVendorUserForLogin: m.find,
  recordLoginFailure: m.fail,
  recordLoginSuccess: m.success,
}));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  signVendorToken: m.sign,
}));

import { POST } from './route';
import { DUMMY_HASH } from '@/server/vendorPortal/users';

const URL_ = 'https://fleet.example/api/vendor/auth/login';
const HEADERS = { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json' };
const GENERIC = { success: false, error: 'Invalid username or password' };

function req(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(URL_, {
    method: 'POST',
    headers: { ...HEADERS, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const creds = { username: 'Ahmad@Vendor.sg', password: 'correct-horse-battery' };
const user = (over: Record<string, unknown> = {}) => ({
  id: 'u1', vendorId: 'v1', username: 'ahmad@vendor.sg', displayName: 'Ahmad', credentialVersion: 1,
  active: true, mustChangePassword: true, passwordHash: '$2b$12$realhash', lockedUntil: null, ...over,
});

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.rate.mockResolvedValue({ allowed: true, remaining: 4, resetIn: 0, justTripped: false });
  m.peek.mockResolvedValue({ allowed: true, remaining: 4, resetIn: 0, justTripped: false });
  m.reset.mockResolvedValue(undefined);
  m.find.mockResolvedValue(user());
  m.compare.mockResolvedValue(true);
  m.sign.mockResolvedValue('signed.jwt.token');
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/vendor/auth/login — request gates', () => {
  it('503 when the portal is disabled', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect((await POST(req(creds))).status).toBe(503);
  });

  it('403 for a foreign origin', async () => {
    const res = await POST(req(creds, { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(m.find).not.toHaveBeenCalled();
  });

  it('415 for a non-JSON content type', async () => {
    expect((await POST(req(creds, { 'content-type': 'text/plain' }))).status).toBe(415);
  });

  it('400 generic for a bad body', async () => {
    const res = await POST(req({ username: 'ab' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Invalid request' });
    expect((await POST(req('not json'))).status).toBe(400);
  });

  it('429 with Retry-After when a failure counter is full; peeking never counts the attempt', async () => {
    m.peek.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false, resetIn: 61_500 });
    const res = await POST(req(creds, { 'x-forwarded-for': '10.0.0.9' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('62');
    expect(m.peek).toHaveBeenCalledWith('vendor-login:fail:ip:10.0.0.9', { max: 20, windowMs: 900_000 });
    expect(m.peek).toHaveBeenCalledWith('vendor-login:fail:user:ahmad@vendor.sg', { max: 5, windowMs: 900_000 });
    expect(m.compare).not.toHaveBeenCalled();
    expect(m.rate).not.toHaveBeenCalled();
  });

  it('a failed compare counts against both the IP and the username', async () => {
    m.compare.mockResolvedValue(false);
    await POST(req(creds, { 'x-forwarded-for': '10.0.0.9' }));
    expect(m.rate).toHaveBeenCalledWith('vendor-login:fail:ip:10.0.0.9', { max: 20, windowMs: 900_000 });
    expect(m.rate).toHaveBeenCalledWith('vendor-login:fail:user:ahmad@vendor.sg', { max: 5, windowMs: 900_000 });
  });

  it('unknown and inactive users count as failures too', async () => {
    m.find.mockResolvedValueOnce(null);
    await POST(req(creds));
    m.find.mockResolvedValueOnce(user({ active: false }));
    await POST(req(creds));
    expect(m.rate).toHaveBeenCalledTimes(4);
  });

  it('success never counts and clears the username failure counter', async () => {
    await POST(req(creds));
    expect(m.rate).not.toHaveBeenCalled();
    expect(m.reset).toHaveBeenCalledWith('vendor-login:fail:user:ahmad@vendor.sg', { max: 5, windowMs: 900_000 });
  });

  it('correct password on a locked account neither counts nor clears', async () => {
    m.find.mockResolvedValue(user({ lockedUntil: new Date(Date.now() + 600_000) }));
    expect((await POST(req(creds))).status).toBe(423);
    expect(m.rate).not.toHaveBeenCalled();
    expect(m.reset).not.toHaveBeenCalled();
  });

  it('successful logins from one IP never throttle (real limiter)', async () => {
    const real = await vi.importActual<typeof import('@/lib/rate-limit')>('@/lib/rate-limit');
    m.rate.mockImplementation(real.checkRateLimit);
    m.peek.mockImplementation(real.peekRateLimit);
    m.reset.mockImplementation(real.resetRateLimit);
    for (let i = 0; i < 40; i++) {
      const res = await POST(req({ ...creds, username: `user${i}@vendor.sg` }, { 'x-forwarded-for': '10.9.9.9' }));
      expect(res.status).toBe(200);
    }
  });

  it('20 failures from one IP throttle that IP (real limiter)', async () => {
    const real = await vi.importActual<typeof import('@/lib/rate-limit')>('@/lib/rate-limit');
    m.rate.mockImplementation(real.checkRateLimit);
    m.peek.mockImplementation(real.peekRateLimit);
    m.compare.mockResolvedValue(false);
    for (let i = 0; i < 20; i++) {
      expect((await POST(req({ ...creds, username: `guess${i}@vendor.sg` }, { 'x-forwarded-for': '10.8.8.8' }))).status).toBe(401);
    }
    expect((await POST(req({ ...creds, username: 'other@vendor.sg' }, { 'x-forwarded-for': '10.8.8.8' }))).status).toBe(429);
    m.compare.mockResolvedValue(true);
    expect((await POST(req(creds, { 'x-forwarded-for': '10.7.7.7' }))).status).toBe(200);
  });

  it('401 without bcrypt for a password over 72 bytes', async () => {
    const res = await POST(req({ ...creds, password: 'x'.repeat(73) }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(GENERIC);
    expect(m.compare).not.toHaveBeenCalled();
    expect(m.find).not.toHaveBeenCalled();
  });
});

describe('POST /api/vendor/auth/login — credential decisions', () => {
  it('unknown user → generic 401, one compare against DUMMY_HASH', async () => {
    m.find.mockResolvedValue(null);
    const res = await POST(req(creds));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(GENERIC);
    expect(m.compare).toHaveBeenCalledTimes(1);
    expect(m.compare).toHaveBeenCalledWith(creds.password, DUMMY_HASH);
  });

  it('inactive user → generic 401 even with the right password', async () => {
    m.find.mockResolvedValue(user({ active: false }));
    const res = await POST(req(creds));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(GENERIC);
    expect(m.compare).toHaveBeenCalledTimes(1);
    expect(m.success).not.toHaveBeenCalled();
  });

  it('locked + wrong password → generic 401, failure not recorded', async () => {
    m.find.mockResolvedValue(user({ lockedUntil: new Date(Date.now() + 600_000) }));
    m.compare.mockResolvedValue(false);
    const res = await POST(req(creds));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(GENERIC);
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('locked + correct password → 423 with the SGT unlock time', async () => {
    m.find.mockResolvedValue(user({ lockedUntil: new Date('2099-01-01T06:45:00Z') }));
    const res = await POST(req(creds));
    expect(res.status).toBe(423);
    expect((await res.json()).error).toBe('Account locked — try again after 14:45');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('wrong password → records failure, audits, generic 401', async () => {
    m.compare.mockResolvedValue(false);
    const res = await POST(req(creds));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(GENERIC);
    expect(m.fail).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VENDOR_LOGIN_FAIL', recordId: 'u1', userId: 0 }));
  });

  it('success → httpOnly strict cookie, no-store, mustChangePassword in body', async () => {
    const res = await POST(req(creds));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { displayName: 'Ahmad', mustChangePassword: true } });
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('fleetops_vendor=signed.jwt.token');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=strict/i);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(m.success).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VENDOR_LOGIN', module: 'vendor-portal' }));
  });

  it('every credential failure returns an identical body', async () => {
    const bodies: unknown[] = [];
    m.find.mockResolvedValueOnce(null);
    bodies.push(await (await POST(req(creds))).json());
    m.find.mockResolvedValueOnce(user({ active: false }));
    bodies.push(await (await POST(req(creds))).json());
    m.compare.mockResolvedValueOnce(false);
    bodies.push(await (await POST(req(creds))).json());
    m.find.mockResolvedValueOnce(user({ lockedUntil: new Date(Date.now() + 600_000) }));
    m.compare.mockResolvedValueOnce(false);
    bodies.push(await (await POST(req(creds))).json());
    for (const b of bodies) expect(b).toEqual(bodies[0]);
    expect(bodies[0]).toEqual(GENERIC);
  });

  it('500 without leaking the error on a DB failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.find.mockRejectedValue(new Error('connection refused at 10.1.2.3'));
    const res = await POST(req(creds));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('10.1.2.3');
    spy.mockRestore();
  });
});
