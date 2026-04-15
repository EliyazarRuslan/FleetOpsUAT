import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/** Returns denied fields for the current user's role: { [module]: string[] } */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    // super_admin can edit everything
    if (user.role === 'super_admin') {
      return NextResponse.json({ success: true, data: { deniedFields: {} } });
    }

    const pool = await getReadPool();
    const result = await pool.request()
      .input('role', sql.VarChar(30), user.role)
      .query('SELECT module, field_name FROM fc_field_permissions WHERE role = @role AND can_edit = 0');

    const deniedFields: Record<string, string[]> = {};
    for (const r of result.recordset) {
      const mod = String(r.module);
      if (!deniedFields[mod]) deniedFields[mod] = [];
      deniedFields[mod].push(String(r.field_name));
    }

    return NextResponse.json({ success: true, data: { deniedFields } });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
