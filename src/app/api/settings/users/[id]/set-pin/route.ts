import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

/**
 * POST /api/settings/users/[id]/set-pin
 *
 * Super-admin sets (or clears) a user's 4-digit check-in PIN.
 * The PIN is bcrypt-hashed (rounds 12) and stored in users.pin_hash.
 *
 * Body: { pin: string }  — exactly 4 digits
 */
const schema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits'),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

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

    const pinHash = await bcrypt.hash(parsed.data.pin, 12);

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, userId)
      .input('hash', sql.VarChar(100), pinHash)
      .query(
        `UPDATE users
         SET pin_hash = @hash, updated_at = GETDATE()
         WHERE id = @id`,
      );

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users set-pin] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to set PIN' }, { status: 500 });
  }
}
