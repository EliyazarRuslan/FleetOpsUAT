import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SignJWT } from 'jose';

vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => ({ request: () => ({}) })),
  getReadPool: vi.fn(async () => ({ request: () => ({}) })),
}));
vi.mock('./schema', () => ({ hasVendorPortalSchema: vi.fn(async () => true) }));
vi.mock('./users', () => ({ findVendorUserForSession: vi.fn() }));

import { getPool } from '@/lib/db';
import { hasVendorPortalSchema } from './schema';
import { findVendorUserForSession, type VendorSessionUser } from './users';
import { VENDOR_COOKIE, clearVendorCookie, setVendorCookie, signVendorToken, verifyVendorRequest } from './session';

const SECRET = 'v'.repeat(40);
const USER: VendorSessionUser = {
  id: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', credentialVersion: 2,
  active: true, mustChangePassword: false,
};

const reqWith = (token?: string) => ({
  cookies: { get: (name: string) => (name === VENDOR_COOKIE && token ? { name, value: token } : undefined) },
}) as never;

const enc = (s: string) => new TextEncoder().encode(s);

function forge(claims: Record<string, unknown>, secret = SECRET, exp: string | number = '1h') {
  return new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setSubject('u1').setIssuedAt()
    .setExpirationTime(exp).sign(enc(secret));
}

beforeEach(() => {
  vi.stubEnv('VENDOR_JWT_SECRET', SECRET);
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.mocked(findVendorUserForSession).mockResolvedValue(USER);
  vi.mocked(hasVendorPortalSchema).mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(findVendorUserForSession).mockReset();
});

describe('verifyVendorRequest', () => {
  it('round-trips a valid token to the principal', async () => {
    const token = await signVendorToken(USER);
    expect(await verifyVendorRequest(reqWith(token))).toEqual({
      vendorUserId: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', mustChangePassword: false,
    });
    expect(findVendorUserForSession).toHaveBeenCalledWith(expect.anything(), 'u1');
  });

  it('returns null without a cookie', async () => {
    expect(await verifyVendorRequest(reqWith())).toBeNull();
  });

  it('revokes when credential_version was bumped', async () => {
    const token = await signVendorToken(USER);
    vi.mocked(findVendorUserForSession).mockResolvedValue({ ...USER, credentialVersion: 3 });
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('revokes an inactive user', async () => {
    const token = await signVendorToken(USER);
    vi.mocked(findVendorUserForSession).mockResolvedValue({ ...USER, active: false });
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('rejects when the user moved to another vendor', async () => {
    const token = await signVendorToken(USER);
    vi.mocked(findVendorUserForSession).mockResolvedValue({ ...USER, vendorId: 'v2' });
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('rejects a deleted user', async () => {
    const token = await signVendorToken(USER);
    vi.mocked(findVendorUserForSession).mockResolvedValue(null);
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('rejects a non-vendor token type even with the vendor secret', async () => {
    const token = await forge({ type: 'mobile', vid: 'v1', cv: 2 });
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
    expect(findVendorUserForSession).not.toHaveBeenCalled();
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await forge({ type: 'vendor', vid: 'v1', cv: 2 }, 'w'.repeat(40));
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('rejects an expired token', async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    const token = await forge({ type: 'vendor', vid: 'v1', cv: 2 }, SECRET, past);
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('returns null when the portal is disabled', async () => {
    const token = await signVendorToken(USER);
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('returns null while the schema is missing', async () => {
    const token = await signVendorToken(USER);
    vi.mocked(hasVendorPortalSchema).mockResolvedValue(false);
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
  });

  it('fails closed on a DB error', async () => {
    const token = await signVendorToken(USER);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getPool).mockRejectedValueOnce(new Error('connection refused'));
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
    expect(log).toHaveBeenCalled();
    expect(String(log.mock.calls[0])).not.toContain(token);
    log.mockRestore();
  });

  it('fails closed when the secret is not configured', async () => {
    const token = await signVendorToken(USER);
    vi.stubEnv('VENDOR_JWT_SECRET', '');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await verifyVendorRequest(reqWith(token))).toBeNull();
    log.mockRestore();
  });
});

describe('cookies', () => {
  function fakeRes() {
    const set = vi.fn();
    return { res: { cookies: { set } } as never, set };
  }

  it('sets an httpOnly SameSite=Strict cookie for 7 days', () => {
    const { res, set } = fakeRes();
    setVendorCookie(res, 'tok');
    expect(set).toHaveBeenCalledWith(VENDOR_COOKIE, 'tok', expect.objectContaining({
      httpOnly: true, sameSite: 'strict', path: '/', maxAge: 7 * 24 * 3600,
    }));
  });

  it('clears with maxAge 0', () => {
    const { res, set } = fakeRes();
    clearVendorCookie(res);
    expect(set).toHaveBeenCalledWith(VENDOR_COOKIE, '', expect.objectContaining({ maxAge: 0, httpOnly: true }));
  });
});
