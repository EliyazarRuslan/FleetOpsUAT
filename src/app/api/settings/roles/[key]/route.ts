import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { ensureCustomRolesTable, isBuiltInRole } from '@/server/customRoles';
import { clearFieldPermissionCache } from '@/server/fieldPermissions';
import { logActionAudit } from '@/server/audit';

/** PATCH — hide/restore a BUILT-IN role in the admin UI. Hiding is cosmetic:
 *  it removes the role from the matrix and role pickers, but users holding it
 *  keep their access. super_admin can never be hidden. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const { key } = await params;
    if (!isBuiltInRole(key)) {
      return NextResponse.json({ success: false, error: 'Only built-in roles can be hidden — delete custom roles instead' }, { status: 400 });
    }
    if (key === 'super_admin') {
      return NextResponse.json({ success: false, error: 'super_admin cannot be hidden' }, { status: 400 });
    }

    const parsed = z.object({ hidden: z.boolean() }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'hidden (boolean) required' }, { status: 400 });
    }

    await ensureCustomRolesTable();
    const pool = await getPool();
    if (parsed.data.hidden) {
      await pool.request().input('key', sql.VarChar(30), key).query(`
        IF NOT EXISTS (SELECT 1 FROM fc_hidden_roles WHERE role_key = @key)
          INSERT INTO fc_hidden_roles (role_key) VALUES (@key)
      `);
    } else {
      await pool.request().input('key', sql.VarChar(30), key)
        .query('DELETE FROM fc_hidden_roles WHERE role_key = @key');
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'settings', recordTable: 'fc_hidden_roles', recordId: key,
      newValue: String(parsed.data.hidden),
      summary: `${parsed.data.hidden ? 'Hid' : 'Restored'} role ${key}`,
    }).catch((e) => console.error('[settings/roles PATCH] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** DELETE — remove a custom role. Built-in roles can't be deleted, and a
 *  role still held by any user is protected (reassign those users first).
 *  Cleans up the role's module-access and field-permission rows. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const { key } = await params;
    if (!/^[a-z][a-z0-9_]{1,29}$/.test(key)) {
      return NextResponse.json({ success: false, error: 'Invalid role key' }, { status: 400 });
    }
    if (isBuiltInRole(key)) {
      return NextResponse.json({ success: false, error: 'Built-in roles cannot be deleted' }, { status: 400 });
    }

    await ensureCustomRolesTable();
    const pool = await getPool();

    const existing = await pool.request()
      .input('key', sql.VarChar(30), key)
      .query('SELECT 1 FROM fc_custom_roles WHERE role_key = @key');
    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Role not found' }, { status: 404 });
    }

    // Refuse while any user still holds the role (primary column or the
    // multi-role CSV) — deleting it would strand them with a ghost role.
    const held = await pool.request()
      .input('key', sql.VarChar(30), key)
      .query(`
        SELECT COUNT(*) AS cnt FROM users
        WHERE role = @key
           OR ',' + REPLACE(ISNULL(roles, ''), ' ', '') + ',' LIKE '%,' + @key + ',%'
      `);
    const cnt = Number(held.recordset[0]?.cnt ?? 0);
    if (cnt > 0) {
      return NextResponse.json(
        { success: false, error: `${cnt} user(s) still hold this role — reassign them first` },
        { status: 409 },
      );
    }

    await pool.request().input('key', sql.VarChar(30), key)
      .query('DELETE FROM fc_custom_roles WHERE role_key = @key');
    await pool.request().input('key', sql.NVarChar(50), key)
      .query('DELETE FROM nav_access WHERE role = @key');
    await pool.request().input('key', sql.VarChar(30), key)
      .query('DELETE FROM fc_field_permissions WHERE role = @key');
    clearFieldPermissionCache();

    logActionAudit(user, {
      action: 'DELETE', module: 'settings', recordTable: 'fc_custom_roles', recordId: key,
      summary: `Deleted role ${key}`,
    }).catch((e) => console.error('[settings/roles DELETE] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
