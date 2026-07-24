import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '@/lib/db';
import { comparePassword, signToken, setTokenCookie } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import type { Role } from '@/types/auth';
import { parseRolesCsv } from '@/types/auth';

const loginSchema = z.object({
  email: z.email().max(255),
  password: z.string().min(1).max(128),
});

// Pre-computed valid bcrypt hash for timing-safe comparison when user not found
const DUMMY_HASH = bcrypt.hashSync('dummy-timing-safe-value', 12);

export async function POST(request: NextRequest) {
  try {
    // Rate limit by IP — use rightmost trusted proxy IP or connection IP
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded
      ? forwarded.split(',').pop()?.trim() || 'unknown'
      : request.headers.get('x-real-ip') || 'unknown';
    const ipLimit = await checkRateLimit(`login:ip:${ip}`);

    if (!ipLimit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts. Try again later.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil(ipLimit.resetIn / 1000)),
          },
        },
      );
    }

    // Validate input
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

    // Rate limit by email to prevent distributed brute-force
    const emailLimit = await checkRateLimit(`login:email:${normalizedEmail}`);
    if (!emailLimit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts for this account. Try again later.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil(emailLimit.resetIn / 1000)),
          },
        },
      );
    }

    // Query user — parameterized query only
    const pool = await getPool();
    const result = await pool
      .request()
      .input('email', sql.VarChar(255), normalizedEmail)
      .query(
        `SELECT id, email, password_hash, full_name, role, roles, branch_id, status, must_change_password
         FROM users
         WHERE LOWER(email) = @email`,
      );

    // Generic error message — never reveal whether email exists
    const genericError = 'Invalid email or password';

    if (result.recordset.length === 0) {
      // Constant-time comparison with valid bcrypt hash to prevent timing attacks
      await comparePassword(password, DUMMY_HASH);
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    const user = result.recordset[0];

    if (user.status !== 'active') {
      return NextResponse.json(
        { success: false, error: 'Account is disabled. Contact your administrator.' },
        { status: 403 },
      );
    }

    const valid = await comparePassword(password, user.password_hash);
    if (!valid) {
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    // Update last_login_at
    await pool
      .request()
      .input('id', sql.Int, user.id)
      .query('UPDATE users SET last_login_at = GETDATE() WHERE id = @id')
      .catch((err) => {
        // Non-critical — don't fail login, but never swallow silently.
        console.error('[auth login] last_login_at stamp failed:', err);
      });

    // Sign token — NEVER include password_hash
    const token = await signToken({
      userId: user.id,
      email: user.email,
      role: user.role as Role,
      roles: parseRolesCsv(user.roles, user.role as Role),
      branchId: user.branch_id,
    });

    const response = NextResponse.json({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        branch_id: user.branch_id,
        must_change_password: user.must_change_password,
      },
    });

    return setTokenCookie(response, token, request);
  } catch (error) {
    // Never expose internal error details to clients
    console.error('[login] Error:', error);
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred' },
      { status: 500 },
    );
  }
}
