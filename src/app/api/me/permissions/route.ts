import { NextRequest, NextResponse } from 'next/server';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { ensureFieldPermissionsTable } from '@/server/fieldPermissions';
import { FIELD_MODULES, MODULE_READ_FIELD, MODULE_CREATE_FIELD } from '@/lib/fieldPermissionCatalog';

/**
 * Returns the current user's effective permissions, mirroring the server-side
 * enforcement exactly (union across held roles):
 * - editableFields / deniedFields — deny-by-default per field, matching
 *   filterEditableFields(); a field is editable only with an explicit
 *   can_edit=1 row for one of the user's roles.
 * - moduleAccess — { canView, canCreate } per module, default allow, revoked
 *   by an explicit can_edit=0 sentinel row (matching canViewModule /
 *   canCreateInModule).
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const roles = rolesOf(user);
    if (roles.includes('super_admin')) {
      const editableFields: Record<string, string[]> = {};
      const moduleAccess: Record<string, { canView: boolean; canCreate: boolean }> = {};
      for (const mod of FIELD_MODULES) {
        editableFields[mod.module] = mod.fields.map((f) => f.key);
        moduleAccess[mod.module] = { canView: true, canCreate: true };
      }
      return NextResponse.json({ success: true, data: { deniedFields: {}, editableFields, moduleAccess } });
    }

    await ensureFieldPermissionsTable();
    const pool = await getReadPool();
    const req = pool.request();
    const placeholders = roles.map((role, i) => {
      req.input(`role${i}`, sql.VarChar(30), role);
      return `@role${i}`;
    });
    const result = await req.query(
      `SELECT role, module, field_name, can_edit FROM fc_field_permissions WHERE role IN (${placeholders.join(', ')})`,
    );

    // key: module::field → true when ANY held role grants, false when only
    // explicit denies exist (same union semantics as the server helpers).
    const merged = new Map<string, boolean>();
    for (const r of result.recordset) {
      const key = `${r.module}::${r.field_name}`;
      merged.set(key, (merged.get(key) ?? false) || !!r.can_edit);
    }

    const deniedFields: Record<string, string[]> = {};
    const editableFields: Record<string, string[]> = {};
    const moduleAccess: Record<string, { canView: boolean; canCreate: boolean }> = {};
    for (const mod of FIELD_MODULES) {
      deniedFields[mod.module] = [];
      editableFields[mod.module] = [];
      for (const field of mod.fields) {
        if (merged.get(`${mod.module}::${field.key}`) === true) editableFields[mod.module].push(field.key);
        else deniedFields[mod.module].push(field.key);
      }
      moduleAccess[mod.module] = {
        canView: merged.get(`${mod.module}::${MODULE_READ_FIELD}`) !== false,
        canCreate: merged.get(`${mod.module}::${MODULE_CREATE_FIELD}`) !== false,
      };
    }

    return NextResponse.json({ success: true, data: { deniedFields, editableFields, moduleAccess } });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
