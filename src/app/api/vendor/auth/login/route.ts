// Vendor portal login (spec §9, §15). Generic 401 for every credential failure
// so the response never reveals whether a username exists; exactly one bcrypt
// compare per attempt (DUMMY_HASH for unknown users) keeps timing flat. A lock
// is only disclosed (423) to someone who proves the correct password.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { getPool } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp } from '@/lib/client-ip';
import { isPasswordTooLong } from '@/lib/vendorPortal/password';
import { assertSameOrigin, portalDisabled, requireJson, vendorJson } from '@/server/vendorPortal/guard';
import { signVendorToken, setVendorCookie, vendorPortalEnabled } from '@/server/vendorPortal/session';
import {
  DUMMY_HASH, findVendorUserForLogin, normaliseUsername, recordLoginFailure, recordLoginSuccess,
  type VendorLoginUser,
} from '@/server/vendorPortal/users';
import { auditVendor } from '@/server/vendorPortal/audit';

const loginSchema = z.object({
  username: z.string().min(3).max(150),
  password: z.string().min(1).max(512),
});

const GENERIC = { success: false, error: 'Invalid username or password' } as const;
const invalidCredentials = () => vendorJson(GENERIC, { status: 401 });

const sgtTime = (d: Date) =>
  d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });

async function rateLimited(ip: string, username: string) {
  for (const key of [`vendor-login:ip:${ip}`, `vendor-login:user:${username}`]) {
    const limit = await checkRateLimit(key);
    if (!limit.allowed) {
      return vendorJson(
        { success: false, error: 'Too many login attempts. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.max(1, Math.ceil(limit.resetIn / 1000))) } },
      );
    }
  }
  return null;
}

async function decide(pool: Awaited<ReturnType<typeof getPool>>, user: VendorLoginUser | null, ok: boolean) {
  if (!user || !user.active) return invalidCredentials();
  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    if (!ok) return invalidCredentials();
    return vendorJson(
      { success: false, error: `Account locked — try again after ${sgtTime(new Date(user.lockedUntil))}` },
      { status: 423 },
    );
  }
  if (!ok) {
    await recordLoginFailure(pool, user.id);
    await auditVendor('VENDOR_LOGIN_FAIL', user, 'Vendor login failed: wrong password');
    return invalidCredentials();
  }
  await recordLoginSuccess(pool, user.id);
  const res = vendorJson({ success: true, data: { displayName: user.displayName, mustChangePassword: user.mustChangePassword } });
  setVendorCookie(res, await signVendorToken(user));
  await auditVendor('VENDOR_LOGIN', user, 'Vendor signed in');
  return res;
}

export async function POST(req: NextRequest) {
  if (!vendorPortalEnabled()) return portalDisabled();
  const rejected = assertSameOrigin(req) ?? requireJson(req);
  if (rejected) return rejected;
  try {
    const parsed = loginSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return vendorJson({ success: false, error: 'Invalid request' }, { status: 400 });
    const { password } = parsed.data;
    const username = normaliseUsername(parsed.data.username);

    const limited = await rateLimited(getClientIp(req), username);
    if (limited) return limited;
    if (isPasswordTooLong(password)) return invalidCredentials();

    const pool = await getPool();
    const user = await findVendorUserForLogin(pool, username);
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    return await decide(pool, user, ok && user !== null);
  } catch (err) {
    console.error('[vendor-auth] login failed:', err instanceof Error ? err.message : String(err));
    return vendorJson({ success: false, error: 'An unexpected error occurred' }, { status: 500 });
  }
}
