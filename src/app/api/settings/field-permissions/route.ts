import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

/** GET — returns permission matrix: { [role]: { [module]: { [field]: boolean } } } */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query('SELECT role, module, field_name, can_edit FROM fc_field_permissions ORDER BY role, module, field_name');

    // Build nested map
    const permissions: Record<string, Record<string, Record<string, boolean>>> = {};
    for (const r of result.recordset) {
      const role = String(r.role);
      const mod = String(r.module);
      const field = String(r.field_name);
      if (!permissions[role]) permissions[role] = {};
      if (!permissions[role][mod]) permissions[role][mod] = {};
      permissions[role][mod][field] = !!r.can_edit;
    }

    return NextResponse.json({ success: true, data: permissions });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** POST — toggle a field permission */
export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user || user.role !== 'super_admin') return NextResponse.json({ success: false, error: 'Admin only' }, { status: 403 });

    const { role, module, fieldName, canEdit } = await request.json();
    if (!role || !module || !fieldName) return NextResponse.json({ success: false, error: 'role, module, fieldName required' }, { status: 400 });

    const pool = await getPool();
    // Upsert
    await pool.request()
      .input('role', sql.VarChar(30), role)
      .input('module', sql.VarChar(50), module)
      .input('field', sql.VarChar(100), fieldName)
      .input('canEdit', sql.Bit, canEdit ? 1 : 0)
      .query(`
        MERGE fc_field_permissions AS t
        USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
        ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
        WHEN MATCHED THEN UPDATE SET can_edit = @canEdit
        WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, @canEdit);
      `);

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
