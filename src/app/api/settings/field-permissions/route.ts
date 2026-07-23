import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { clearFieldPermissionCache, ensureFieldPermissionsTable } from '@/server/fieldPermissions';

/** GET — returns permission matrix: { [role]: { [module]: { [field]: boolean } } } */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    await ensureFieldPermissionsTable();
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

const fieldEntry = z.object({
  fieldName: z.string().trim().min(1).max(100),
  canEdit: z.boolean(),
});

// Single toggle (legacy shape) or a bulk list for the same role+module
// (grant-all / revoke-all from the settings UI).
const upsertSchema = z.object({
  role: z.string().trim().min(1).max(30),
  module: z.string().trim().min(1).max(50),
  fieldName: z.string().trim().min(1).max(100).optional(),
  canEdit: z.boolean().optional(),
  fields: z.array(fieldEntry).min(1).max(100).optional(),
}).refine((v) => v.fields || (v.fieldName && v.canEdit !== undefined), {
  message: 'Provide fields[] or fieldName + canEdit',
});

/** POST — upsert one or many field permissions for a role+module */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const parsed = upsertSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { role, module, fieldName, canEdit, fields } = parsed.data;
    const entries = fields ?? [{ fieldName: fieldName as string, canEdit: canEdit as boolean }];

    await ensureFieldPermissionsTable();
    const pool = await getPool();
    for (const entry of entries) {
      await pool.request()
        .input('role', sql.VarChar(30), role)
        .input('module', sql.VarChar(50), module)
        .input('field', sql.VarChar(100), entry.fieldName)
        .input('canEdit', sql.Bit, entry.canEdit ? 1 : 0)
        .query(`
          MERGE fc_field_permissions AS t
          USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
          ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
          WHEN MATCHED THEN UPDATE SET can_edit = @canEdit
          WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, @canEdit);
        `);
    }

    // Apply immediately — without this the 60s in-memory cache keeps serving
    // the old matrix and admin toggles look broken.
    clearFieldPermissionCache();

    return NextResponse.json({ success: true, data: { updated: entries.length } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
