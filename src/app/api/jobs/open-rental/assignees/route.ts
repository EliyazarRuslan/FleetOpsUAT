import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { parseRolesCsv, type Role } from '@/types/auth';

const LIST_ROLES: Role[] = [
  'cce',
  'customer_service',
  'super_admin',
  'branch_manager',
];

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  roles: string | null;
  status: string;
}

/** Active users who can be assigned as the open-rental sales exec (Customer Service role). */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, LIST_ROLES);

    const pool = await getReadPool();
    const result = await pool.request().query<UserRow>(`
      SELECT id, email, full_name, role, roles, status
      FROM users
      WHERE status = 'active'
      ORDER BY full_name, email
    `);

    const data = result.recordset.flatMap((row) => {
      const roles = parseRolesCsv(row.roles, row.role);
      if (!roles.includes('customer_service')) return [];
      return [{
        id: row.id,
        email: row.email,
        full_name: row.full_name,
        role: row.role,
        roles,
        status: row.status,
      }];
    });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[jobs open-rental assignees]', error);
    return NextResponse.json({ success: false, error: 'Failed to load assignees' }, { status: 500 });
  }
}
