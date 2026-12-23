import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '@/lib/db';
import { comparePassword, signToken, setTokenCookie } from '@/lib/auth';
import { loginFailures, WEB_LOGIN_FAIL_LIMITS } from '@/lib/login-limits';
import { lockoutAfterFailure, PERMANENT_LOCK_SQL } from '@/lib/login-lockout';
import { loginContext, recordLoginEvent } from '@/lib/login-events';
import type { Role } from '@/types/auth';
import { parseRolesCsv } from '@/types/auth';

const loginSchema = z.object({
  email: z.email().max(255),
  password: z.string().min(1).max(128),
});

// Pre-computed valid bcrypt hash for timing-safe comparison when user not found
const DUMMY_HASH = bcrypt.hashSync('dummy-timing-safe-value', 12);

const SURFACE = 'web-password' as const;

export async function POST(request: NextRequest) {
  try {
    const ctx = loginContext(request);

    const failures = loginFailures(WEB_LOGIN_FAIL_LIMITS, ctx.ip);
    // Log 'rate_limited' once, on the failure that fills a bucket — not per
    // blocked request, or a 429 flood would queue an insert per request.
    const countFailure = async (email?: string) => {
      const { ipFilled, emailFilled } = await failures.count(email);
      if (ipFilled) recordLoginEvent({ surface: SURFACE, outcome: 'rate_limited', email: null, userId: null, ...ctx });
      if (emailFilled) recordLoginEvent({ surface: SURFACE, outcome: 'rate_limited', email: email ?? null, userId: null, ...ctx });
    };
    const ipLimit = await failures.peekIp();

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
      await countFailure();
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      await countFailure();
      return NextResponse.json(
        { success: false, error: 'Invalid email or password format' },
        { status: 400 },
      );
    }

    const { email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    // Rate limit by email to prevent distributed brute-force
    const emailLimit = await failures.peekEmail(normalizedEmail);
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
        `SELECT id, email, password_hash, full_name, role, roles, branch_id, status, must_change_password,
                failed_login_count, locked_until,
                CASE WHEN locked_until IS NOT NULL AND locked_until > GETDATE() THEN 1 ELSE 0 END AS is_locked
         FROM users
         WHERE LOWER(email) = @email`,
      );

    // Generic error message — never reveal whether email exists
    const genericError = 'Invalid email or password';

    if (result.recordset.length === 0) {
      // Constant-time comparison with valid bcrypt hash to prevent timing attacks
      await comparePassword(password, DUMMY_HASH);
      await countFailure(normalizedEmail);
      recordLoginEvent({ surface: SURFACE, outcome: 'unknown_user', email: normalizedEmail, userId: null, ...ctx });
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    const user = result.recordset[0];

    if (user.status !== 'active') {
      await countFailure(normalizedEmail);
      recordLoginEvent({ surface: SURFACE, outcome: 'disabled', email: normalizedEmail, userId: user.id, ...ctx });
      return NextResponse.json(
        { success: false, error: 'Account is disabled. Contact your administrator.' },
        { status: 403 },
      );
    }

    if (user.is_locked) {
      // Same body and timing as a bad password — never reveal lock state.
      await comparePassword(password, DUMMY_HASH);
      await countFailure(normalizedEmail);
      recordLoginEvent({ surface: SURFACE, outcome: 'locked', email: normalizedEmail, userId: user.id, ...ctx });
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    const valid = await comparePassword(password, user.password_hash);
    if (!valid) {
      await countFailure(normalizedEmail);
      const step = lockoutAfterFailure(Number(user.failed_login_count ?? 0));
      await pool
        .request()
        .input('id', sql.Int, user.id)
        .input('count', sql.Int, step.failedCount)
        .input('lockSeconds', sql.Int, step.lockSeconds)
        .input('permanent', sql.Bit, step.permanent ? 1 : 0)
        .input('permanentUntil', sql.VarChar(10), PERMANENT_LOCK_SQL)
        .query(
          `UPDATE users
           SET failed_login_count = @count,
               locked_until = CASE
                 WHEN @permanent = 1 THEN CAST(@permanentUntil AS DATETIME2)
                 WHEN @lockSeconds > 0 THEN DATEADD(second, @lockSeconds, GETDATE())
                 ELSE NULL
               END
           WHERE id = @id`,
        )
        .catch((err) => {
          // Never fail closed on the counter write, but never swallow silently either.
          console.error('[auth login] failed-attempt stamp failed:', err);
        });
      recordLoginEvent({ surface: SURFACE, outcome: 'bad_password', email: normalizedEmail, userId: user.id, ...ctx });
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }

    await failures.resetEmail(normalizedEmail);

    // Update last_login_at
    await pool
      .request()
      .input('id', sql.Int, user.id)
      .query('UPDATE users SET last_login_at = GETDATE(), failed_login_count = 0, locked_until = NULL WHERE id = @id')
      .catch((err) => {
        // Non-critical — don't fail login, but never swallow silently.
        console.error('[auth login] last_login_at stamp failed:', err);
      });

    recordLoginEvent({ surface: SURFACE, outcome: 'success', email: normalizedEmail, userId: user.id, ...ctx });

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
