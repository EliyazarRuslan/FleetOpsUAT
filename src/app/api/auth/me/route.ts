import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { rolesOf, parseRolesCsv } from '@/types/auth';
import type { Role } from '@/types/auth';

export async function GET(request: NextRequest) {
  try {
    const authUser = await getUserFromRequest(request);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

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
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred' },
      { status: 500 },
    );
  }
}
