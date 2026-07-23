import { NextRequest, NextResponse } from 'next/server';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/** Nav modules granted to the current user's roles via the Module Access
 *  matrix (nav_access). Additive on top of the hardcoded NAV_ITEMS role
 *  lists — this is what lets admin-created custom roles see modules. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const roles = rolesOf(user);
    const pool = await getReadPool();
    const req = pool.request();
    const placeholders = roles.map((role, i) => {
      req.input(`role${i}`, sql.NVarChar(50), role);
      return `@role${i}`;
    });
    const result = await req.query(
      `SELECT DISTINCT nav_href FROM nav_access WHERE has_access = 1 AND role IN (${placeholders.join(', ')})`,
    );

    return NextResponse.json({
      success: true,
      data: result.recordset.map((r: Record<string, unknown>) => String(r.nav_href)),
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
