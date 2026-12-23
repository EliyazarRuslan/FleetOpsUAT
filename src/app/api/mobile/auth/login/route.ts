import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { db } from '@/server/db';
import { comparePassword, signMobileToken } from '@/lib/mobile-auth';
import { loginFailures, MOBILE_LOGIN_FAIL_LIMITS } from '@/lib/login-limits';
import { getClientIp } from '@/lib/client-ip';

import { getLinkedWebAccount, currentMobileRole } from '@/server/sessionAccount';

const loginSchema = z.object({
  email: z.email().max(255),
  password: z.string().min(1).max(128),
});

// Pre-computed valid bcrypt hash for timing-safe comparison when user not found.
const DUMMY_HASH = bcrypt.hashSync('dummy-timing-safe-value', 12);

export async function POST(request: NextRequest) {
  try {
    const failures = loginFailures(MOBILE_LOGIN_FAIL_LIMITS, getClientIp(request));
    const ipLimit = await failures.peekIp();

    if (!ipLimit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts. Try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil(ipLimit.resetIn / 1000)) },
        },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      await failures.count();
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      await failures.count();
      return NextResponse.json(
        { success: false, error: 'Invalid email or password format' },
        { status: 400 },
      );
    }

    const { email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    const emailLimit = await failures.peekEmail(normalizedEmail);
    if (!emailLimit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts for this account. Try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil(emailLimit.resetIn / 1000)) },
        },
      );
    }

    const genericError = 'Invalid credentials';

    const user = await db.mobileUser.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      // Constant-time compare to prevent timing attacks
      await comparePassword(password, DUMMY_HASH);
      await failures.count(normalizedEmail);
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    if (!user.active) {
      await failures.count(normalizedEmail);
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    // Linked accounts share the web credential, so resets take effect immediately.
    const account = await getLinkedWebAccount(user.email);
    if (account && (account.status !== 'active' || account.must_change_password || (account.locked_until && new Date(account.locked_until).getTime() > Date.now()))) {
      await failures.count(normalizedEmail);
      return NextResponse.json({ success: false, error: account.must_change_password ? 'Change your password in the web console first' : genericError }, { status: 401 });
    }
    const valid = await comparePassword(password, account?.password_hash ?? user.passwordHash);
    if (!valid) {
      await failures.count(normalizedEmail);
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    await failures.resetEmail(normalizedEmail);

    // Update lastLoginAt — non-critical
    await db.mobileUser
      .update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      })
      .catch((error) => { console.error('[mobile-login] last login stamp failed:', error); });

    const token = await signMobileToken(user);

    return NextResponse.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: currentMobileRole(account, user.role),
        },
      },
    });
  } catch (error) {
    console.error('[mobile-login] Error:', error);
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred' },
      { status: 500 },
    );
  }
}
