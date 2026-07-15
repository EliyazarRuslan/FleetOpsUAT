import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { parseRolesCsv } from '@/types/auth';
import type { Role } from '@/types/auth';

/** Users active within this window (minutes) are listed at all. */
const ACTIVE_WINDOW_MINUTES = 30;
/** Users active within this window (minutes) count as "online" vs "idle". */
const ONLINE_WINDOW_MINUTES = 5;

/**
 * GET /api/settings/active-sessions — super_admin only.
 *
 * Lists users with recent activity (last 30 min) and derives a presence flag
 * server-side. Activity is stamped on each authenticated request; see
 * stampActivity() in src/lib/auth.ts.
 */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getReadPool();
    const result = await pool
      .request()
      .query(`
        SELECT id, email, full_name, role, roles, last_login_at, last_activity_at
        FROM users
        WHERE last_activity_at IS NOT NULL
          AND last_activity_at >= DATEADD(MINUTE, -${ACTIVE_WINDOW_MINUTES}, SYSUTCDATETIME())
        ORDER BY last_activity_at DESC
      `);

    const onlineCutoffMs = ONLINE_WINDOW_MINUTES * 60_000;
    const now = Date.now();

    const sessions = result.recordset.map((row) => {
      const lastActivityMs = row.last_activity_at ? new Date(row.last_activity_at).getTime() : 0;
      const presence: 'online' | 'idle' =
        now - lastActivityMs <= onlineCutoffMs ? 'online' : 'idle';
      return {
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        role: row.role,
        roles: parseRolesCsv(row.roles as string | null | undefined, row.role as Role),
        last_login_at: row.last_login_at,
        last_activity_at: row.last_activity_at,
        presence,
      };
    });

    return NextResponse.json({ success: true, data: sessions });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    // Most likely the column has not been migrated yet — surface a helpful hint.
    const message = error instanceof Error ? error.message : String(error);
    if (/last_activity_at/i.test(message) && /invalid column|column name/i.test(message)) {
      return NextResponse.json(
        { success: false, error: 'Active Sessions is not set up yet. Run scripts/add-users-last-activity.ts to add the last_activity_at column.' },
        { status: 500 },
      );
    }
    console.error('[settings/active-sessions] load failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load active sessions' }, { status: 500 });
  }
}
