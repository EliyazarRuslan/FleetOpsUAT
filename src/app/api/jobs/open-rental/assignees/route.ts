import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool } from '@/lib/db';
import { parseRolesCsv, type Role } from '@/types/auth';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';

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
    await requireModuleView(request, 'open-rentals', { legacyRoles: LIST_ROLES });

    const pool = await getReadPool();
    const result = await pool.request().query<UserRow>(`
      SELECT id, email, full_name, role, roles, status
      FROM users
      WHERE status = 'active'
      ORDER BY full_name, email
    `);

    // Service / test logins (e.g. AppAdmin) are never offered as sales exec.
    const people = withoutServiceAccounts(result.recordset, (r) => ({ email: r.email, name: r.full_name }));
    const data = people.flatMap((row) => {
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
