import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { rolesOf, parseRolesCsv } from '@/types/auth';
import type { Role } from '@/types/auth';
import { DEFAULT_THEME, THEME_PREF_KEY, parseStoredTheme, type ThemePref } from '@/lib/theme/theme';

/** Display preference only — a failure must never block the session probe. */
async function readTheme(userId: number): Promise<ThemePref> {
  try {
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('uid', sql.Int, userId)
      .input('key', sql.NVarChar(100), THEME_PREF_KEY)
      .query('SELECT value FROM fc_user_preferences WHERE user_id = @uid AND pref_key = @key');
    return parseStoredTheme((result.recordset[0] as { value: string | null } | undefined)?.value ?? null);
  } catch (err) {
    console.error('[auth/me] theme read failed:', err);
    return DEFAULT_THEME;
  }
}

/** Upper bound on the theme read so a slow read pool cannot stall the auth probe. */
const THEME_READ_TIMEOUT_MS = 1500;

/** Never rejects: readTheme catches internally and the timer always resolves. */
async function readThemeWithTimeout(userId: number): Promise<ThemePref> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ThemePref>((resolve) => {
    timer = setTimeout(() => {
      console.error('[auth/me] theme read timed out');
      resolve(DEFAULT_THEME);
    }, THEME_READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([readTheme(userId), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: NextRequest) {
  try {
    const authUser = await getUserFromRequest(request);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    // Start in parallel with the user query; never rejects, so early returns are safe.
    const themePromise = readThemeWithTimeout(authUser.userId);

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, authUser.userId)
      .query(
        `SELECT id, email, full_name, role, roles, branch_id, status, must_change_password, last_login_at
         FROM users
         WHERE id = @id AND status = 'active'`,
      );

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 },
      );
    }

    const user = result.recordset[0];
    const primaryRole = user.role as Role;
    const roles = rolesOf({ role: primaryRole, roles: parseRolesCsv(user.roles as string | null, primaryRole) });
    const theme = await themePromise;

    // Never return password_hash or sensitive internals
    return NextResponse.json({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        full_name: user.full_name,
        role: primaryRole,
        roles,
        branch_id: user.branch_id,
        status: user.status,
        must_change_password: user.must_change_password,
        last_login_at: user.last_login_at,
        theme,
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred' },
      { status: 500 },
    );
  }
}
