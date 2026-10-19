import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verify: vi.fn(), sign: vi.fn(), compare: vi.fn(), find: vi.fn(), fail: vi.fn(), change: vi.fn(),
  rate: vi.fn(), audit: vi.fn(),
}));
vi.mock('bcryptjs', () => ({ default: { compare: m.compare } }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(async () => ({ request: () => ({}) })), getReadPool: vi.fn(), sql: {} }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate }));
vi.mock('@/server/audit', () => ({ logAudit: m.audit }));
vi.mock('@/server/vendorPortal/session', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/session')>()),
  verifyVendorRequest: m.verify,
  signVendorToken: m.sign,
}));
vi.mock('@/server/vendorPortal/users', async (orig) => ({
  ...(await orig<typeof import('@/server/vendorPortal/users')>()),
  findVendorUserForLogin: m.find,
  recordLoginFailure: m.fail,
  changeOwnPassword: m.change,
}));

import { POST } from './route';

const principal = { vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: true };
const user = (cv = 1) => ({
  id: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', credentialVersion: cv,
  active: true, mustChangePassword: cv === 1, passwordHash: '$2b$12$hash', lockedUntil: null,
});
const req = (body: unknown) => new NextRequest('https://fleet.example/api/vendor/auth/password', {
  method: 'POST',
  headers: { origin: 'https://fleet.example', host: 'fleet.example', 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const STRONG = 'Tr1cky-Horse-Battery';

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.verify.mockResolvedValue(principal);
  m.rate.mockResolvedValue({ allowed: true, resetIn: 0 });
  m.find.mockReset().mockResolvedValueOnce(user(1)).mockResolvedValueOnce(user(2));
  m.compare.mockResolvedValue(true);
  m.sign.mockResolvedValue('new.jwt');
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/vendor/auth/password', () => {
  it('401 without a session', async () => {
    m.verify.mockResolvedValue(null);
    expect((await POST(req({ current: 'a', next: STRONG }))).status).toBe(401);
  });

  it('wrong current password → 400 and counts a failure', async () => {
    m.compare.mockResolvedValue(false);
    const res = await POST(req({ current: 'wrong-one', next: STRONG }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Current password is incorrect');
    expect(m.fail).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(m.change).not.toHaveBeenCalled();
  });

  it('wrong current password audits VENDOR_PASSWORD_CHANGE_FAIL', async () => {
    m.compare.mockResolvedValue(false);
    await POST(req({ current: 'wrong-one', next: STRONG }));
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VENDOR_PASSWORD_CHANGE_FAIL', recordId: 'u1' }));
  });

  it('too-long current password → 400 without bcrypt or a failure count', async () => {
    const res = await POST(req({ current: 'x'.repeat(73), next: STRONG }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Current password is incorrect');
    expect(m.compare).not.toHaveBeenCalled();
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('locked + wrong current → 400 incorrect, lock not revealed, no failure recorded', async () => {
    m.find.mockReset().mockResolvedValue({ ...user(1), lockedUntil: new Date(Date.now() + 600_000) });
    m.compare.mockResolvedValue(false);
    const res = await POST(req({ current: 'wrong-one', next: STRONG }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Current password is incorrect');
    expect(m.compare).toHaveBeenCalledTimes(1);
    expect(m.fail).not.toHaveBeenCalled();
  });

  it('locked + correct current → 423 with the SGT unlock time, no change', async () => {
    m.find.mockReset().mockResolvedValue({ ...user(1), lockedUntil: new Date('2099-01-01T06:45:00Z') });
    const res = await POST(req({ current: 'old-password-1', next: STRONG }));
    expect(res.status).toBe(423);
    expect((await res.json()).error).toBe('Account locked — try again after 14:45');
    expect(m.change).not.toHaveBeenCalled();
  });

  it('reusing the current password → 400', async () => {
    const res = await POST(req({ current: STRONG, next: STRONG }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Choose a new password');
    expect(m.change).not.toHaveBeenCalled();
  });

  it('weak password → 400 with problems', async () => {
    const res = await POST(req({ current: 'old-password-1', next: 'short' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Password does not meet the rules');
    expect(body.problems).toContain('At least 12 characters');
    expect(m.change).not.toHaveBeenCalled();
  });

  it('rate limited per vendor user', async () => {
    m.rate.mockResolvedValue({ allowed: false, resetIn: 30_000 });
    const res = await POST(req({ current: 'old-password-1', next: STRONG }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(m.rate).toHaveBeenCalledWith('vendor-pw:u1');
  });

  it('success → changes password, re-issues the cookie for the new credential version, audits', async () => {
    const res = await POST(req({ current: 'old-password-1', next: STRONG }));
    expect(res.status).toBe(200);
    expect(m.change).toHaveBeenCalledWith('u1', STRONG);
    expect(m.sign).toHaveBeenCalledWith(expect.objectContaining({ credentialVersion: 2 }));
    expect(res.headers.get('set-cookie')).toContain('fleetops_vendor=new.jwt');
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VENDOR_PASSWORD_CHANGE', recordId: 'u1' }));
  });
});
