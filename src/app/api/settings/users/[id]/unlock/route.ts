import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

/**
 * POST /api/settings/users/[id]/unlock
 *
 * Super-admin clears a brute-force lockout: failed_login_count → 0,
 * locked_until → NULL. Temporary locks expire on their own; the permanent
 * lock (15+ consecutive failures, src/lib/login-lockout.ts) needs this.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id, 10);
    if (Number.isNaN(userId)) {
      return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, userId)
      .query(
        `UPDATE users
         SET failed_login_count = 0, locked_until = NULL, updated_at = GETDATE()
         WHERE id = @id`,
      );

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    logActionAudit(actor, {
      action: 'UPDATE', module: 'settings', recordTable: 'users', recordId: String(userId),
      fieldName: 'locked_until',
      summary: `Cleared sign-in lockout for user ${userId}`,
    }).catch((e) => console.error('[settings/users unlock] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users unlock] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to unlock user' }, { status: 500 });
  }
}
