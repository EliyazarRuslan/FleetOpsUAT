import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { db } from '@/server/db';
import { comparePassword, signMobileToken } from '@/lib/mobile-auth';
import { checkRateLimit } from '@/lib/rate-limit';

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
});

// Pre-computed valid bcrypt hash for timing-safe comparison when user not found.
const DUMMY_HASH = bcrypt.hashSync('dummy-timing-safe-value', 12);

export async function POST(request: NextRequest) {
  try {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded
      ? forwarded.split(',').pop()?.trim() || 'unknown'
      : request.headers.get('x-real-ip') || 'unknown';
    const ipLimit = await checkRateLimit(`mobile-login:ip:${ip}`);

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
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid email or password format' },
        { status: 400 },
      );
    }

    const { email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    const emailLimit = await checkRateLimit(`mobile-login:email:${normalizedEmail}`);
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
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    if (!user.active) {
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    const valid = await comparePassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    // Update lastLoginAt — non-critical
    await db.mobileUser
      .update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      })
      .catch(() => {
        // swallow — login should succeed even if the update fails
      });

    const token = await signMobileToken(user);

    return NextResponse.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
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
