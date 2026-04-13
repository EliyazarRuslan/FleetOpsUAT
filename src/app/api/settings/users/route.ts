import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT id, email, full_name, role, branch_id, status, must_change_password, last_login_at, created_at
      FROM users
      ORDER BY id
    `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load users' }, { status: 500 });
  }
}
