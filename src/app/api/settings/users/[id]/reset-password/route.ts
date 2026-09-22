import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError, hashPassword } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

/**
 * POST /api/settings/users/[id]/reset-password
 *
 * Super-admin manually sets a user's password (e.g. to provision mobile-app
 * access for a runner who has no SSO). Hashes with bcrypt and writes
 * users.password_hash. Linked mobile password login reads this same credential;
 * changing it also invalidates credential-versioned web/mobile sessions.
 *
 * Body: { password: string (>=8), requireChange?: boolean }
 *   requireChange=true forces the user to change it on next web login
 *   (mobile password login waits until that change is complete).
 */
const schema = z.object({
  password: z.string().min(8).max(128),
  requireChange: z.boolean().optional(),
});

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

    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
        { status: 400 },
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const mustChange = parsed.data.requireChange ? 1 : 0;

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, userId)
      .input('hash', sql.VarChar(255), passwordHash)
      .input('mcp', sql.Bit, mustChange)
      .query(
        `UPDATE users
         SET password_hash = @hash, must_change_password = @mcp,
             failed_login_count = 0, locked_until = NULL, updated_at = GETDATE()
         WHERE id = @id`,
      );

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    // Record that a reset happened — never the password or its hash.
    logActionAudit(actor, {
      action: 'UPDATE', module: 'settings', recordTable: 'users', recordId: String(userId),
      fieldName: 'password_hash',
      summary: `Reset password for user ${userId}${parsed.data.requireChange ? ' (must change on next login)' : ''} (sign-in lock cleared)`,
    }).catch((e) => console.error('[settings/users reset-password] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users reset-password] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to reset password' }, { status: 500 });
  }
}
