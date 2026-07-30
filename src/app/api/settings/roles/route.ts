import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { BUILT_IN_ROLES, ensureCustomRolesTable, isBuiltInRole, getHiddenRoleKeys } from '@/server/customRoles';
import { logActionAudit } from '@/server/audit';

/** GET — all roles: built-in (fixed, with hidden flag) + custom (fc_custom_roles). */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    await ensureCustomRolesTable();
    const hidden = await getHiddenRoleKeys();
    const pool = await getReadPool();
    const result = await pool.request().query('SELECT role_key, label FROM fc_custom_roles ORDER BY label');

    const roles = [
      ...BUILT_IN_ROLES.map((r) => ({ key: r, builtIn: true, hidden: hidden.has(r) })),
      ...result.recordset.map((r: Record<string, unknown>) => ({
        key: String(r.role_key),
        label: String(r.label),
        builtIn: false,
        hidden: false,
      })),
    ];

    return NextResponse.json({ success: true, data: roles });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const createSchema = z.object({
  label: z.string().trim().min(2, 'Role name too short').max(50, 'Role name too long'),
});

/** POST — create a custom role. Key is derived from the label
 *  (lowercase snake_case, ≤30 chars to fit every role column). */
export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const label = parsed.data.label;

    const key = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30);
    if (!/^[a-z][a-z0-9_]{1,29}$/.test(key)) {
      return NextResponse.json({ success: false, error: 'Role name must produce a valid key (start with a letter, letters/numbers only)' }, { status: 400 });
    }
    if (isBuiltInRole(key)) {
      return NextResponse.json({ success: false, error: `"${key}" is a built-in role` }, { status: 409 });
    }

    await ensureCustomRolesTable();
    const pool = await getPool();
    const dup = await pool.request()
      .input('key', sql.VarChar(30), key)
      .query('SELECT 1 FROM fc_custom_roles WHERE role_key = @key');
    if (dup.recordset.length > 0) {
      return NextResponse.json({ success: false, error: `Role "${key}" already exists` }, { status: 409 });
    }

    await pool.request()
      .input('key', sql.VarChar(30), key)
      .input('label', sql.NVarChar(100), label)
      .query('INSERT INTO fc_custom_roles (role_key, label) VALUES (@key, @label)');

    logActionAudit(user, {
      action: 'CREATE', module: 'settings', recordTable: 'fc_custom_roles', recordId: key,
      summary: `Created role ${key} (${label})`,
    }).catch((e) => console.error('[settings/roles POST] audit failed:', e));

    return NextResponse.json({ success: true, data: { key, label, builtIn: false } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
