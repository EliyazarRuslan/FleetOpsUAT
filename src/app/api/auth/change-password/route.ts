import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, comparePassword, hashPassword } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { z } from 'zod';

const schema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { currentPassword, newPassword } = parsed.data;

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, user.userId)
      .query('SELECT password_hash FROM users WHERE id = @id');

    if (result.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    const valid = await comparePassword(currentPassword, result.recordset[0].password_hash);
    if (!valid) {
      return NextResponse.json({ success: false, error: 'Current password is incorrect' }, { status: 403 });
    }

    const newHash = await hashPassword(newPassword);

    await pool.request()
      .input('id', sql.Int, user.userId)
      .input('hash', sql.NVarChar(255), newHash)
      .query('UPDATE users SET password_hash = @hash, must_change_password = 0, updated_at = GETDATE() WHERE id = @id');

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false, error: 'Password change failed' }, { status: 500 });
  }
}
