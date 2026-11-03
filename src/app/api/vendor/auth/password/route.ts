// Vendor's own password change (spec §15). Verifies the current password,
// applies the policy, bumps credential_version (killing other sessions) and
// re-issues this session's cookie so the caller stays signed in.
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { getPool } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import { isPasswordTooLong, passwordProblems } from '@/lib/vendorPortal/password';
import { isLocked, lockedResponse, requireJson, requireVendor, vendorJson } from '@/server/vendorPortal/guard';
import { setVendorCookie, signVendorToken, type VendorPrincipal } from '@/server/vendorPortal/session';
import {
  VendorUserError, changeOwnPassword, findVendorUserForLogin, recordLoginFailure,
} from '@/server/vendorPortal/users';
import { auditVendor } from '@/server/vendorPortal/audit';

const schema = z.object({
  current: z.string().min(1).max(512),
  next: z.string().min(1).max(512),
});

const fail = (error: string, status = 400) => vendorJson({ success: false, error }, { status });

async function change(principal: VendorPrincipal, current: string, next: string) {
  const pool = await getPool();
  const user = await findVendorUserForLogin(pool, principal.username);
  if (!user || !user.active || user.id !== principal.vendorUserId) return fail('Not signed in', 401);
  // Too long can never match (bcrypt truncates at 72 bytes): incorrect, no compare, no failure count.
  if (isPasswordTooLong(current)) return fail('Current password is incorrect');
  const ok = await bcrypt.compare(current, user.passwordHash);
  // As at login, the lock is only revealed to someone who proves the password.
  if (isLocked(user.lockedUntil)) return ok ? lockedResponse(user.lockedUntil) : fail('Current password is incorrect');
  if (!ok) {
    await recordLoginFailure(pool, user.id);
    await auditVendor('VENDOR_PASSWORD_CHANGE_FAIL', user, 'Vendor password change failed: wrong current password');
    return fail('Current password is incorrect');
  }
  if (next === current) return fail('Choose a new password');
  const problems = passwordProblems(next, user.username);
  if (problems.length > 0) {
    return vendorJson({ success: false, error: 'Password does not meet the rules', problems }, { status: 400 });
  }
  await changeOwnPassword(user.id, next);
  const fresh = await findVendorUserForLogin(pool, principal.username);
  if (!fresh) return fail('Not signed in', 401);
  const res = vendorJson({ success: true });
  setVendorCookie(res, await signVendorToken(fresh));
  await auditVendor('VENDOR_PASSWORD_CHANGE', user, 'Vendor changed own password');
  return res;
}

export async function POST(req: NextRequest) {
  const guard = await requireVendor(req, { allowPasswordChange: true });
  if ('response' in guard) return guard.response;
  const notJson = requireJson(req);
  if (notJson) return notJson;
  const { principal } = guard;
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail('Invalid request');
    const limit = await checkRateLimit(`vendor-pw:${principal.vendorUserId}`);
    if (!limit.allowed) {
      return vendorJson(
        { success: false, error: 'Too many attempts. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.max(1, Math.ceil(limit.resetIn / 1000))) } },
      );
    }
    return await change(principal, parsed.data.current, parsed.data.next);
  } catch (err) {
    if (err instanceof VendorUserError) return fail(err.message, err.status);
    console.error('[vendor-auth] password change failed:', err instanceof Error ? err.message : String(err));
    return fail('An unexpected error occurred', 500);
  }
}
