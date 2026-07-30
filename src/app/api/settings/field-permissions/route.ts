import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { clearFieldPermissionCache, ensureFieldPermissionsTable } from '@/server/fieldPermissions';
import { getValidRoleKeys } from '@/server/customRoles';
import { logActionAudit } from '@/server/audit';
import type { AuthUser } from '@/types/auth';
import {
  ACTION_PREFIX,
  MODULE_CREATE_FIELD,
  MODULE_READ_FIELD,
  getAccessModule,
} from '@/lib/accessCatalog';

/** GET — returns permission matrix: { [role]: { [module]: { [field]: boolean } } } */
export async function GET(request: NextRequest) {
  try {
    // The whole matrix (every role's grants) is an admin surface — the
    // Access Control screen is the only consumer.
    await requireRole(request, ['super_admin']);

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
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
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
  fields: z.array(fieldEntry).min(1).max(200).optional(),
}).refine((v) => v.fields || (v.fieldName && v.canEdit !== undefined), {
  message: 'Provide fields[] or fieldName + canEdit',
});

// Bulk "copy from role" — clones every grant of `copyFrom` onto `role`.
const copySchema = z.object({
  role: z.string().trim().min(1).max(30),
  copyFrom: z.string().trim().min(1).max(30),
});

/**
 * Names writable through this endpoint, per the access catalog: the two module
 * sentinels, a catalogued field key, or `__action__:<catalogued action key>`.
 * Anything else (typos, retired fields, the `__policy__` marker row) is
 * rejected so fc_field_permissions can't drift away from the catalog.
 */
function rejectUnknownName(module: string, fieldName: string): string | null {
  const mod = getAccessModule(module);
  if (!mod) return `Unknown module "${module}"`;
  if (fieldName === MODULE_READ_FIELD || fieldName === MODULE_CREATE_FIELD) return null;
  if (fieldName.startsWith(ACTION_PREFIX)) {
    const key = fieldName.slice(ACTION_PREFIX.length);
    return mod.actions.some((a) => a.key === key)
      ? null
      : `"${key}" is not an action of module "${module}"`;
  }
  return mod.fields.some((f) => f.key === fieldName)
    ? null
    : `"${fieldName}" is not a field of module "${module}"`;
}

/** POST — upsert field/action permissions for a role+module, or clone a whole
 *  role's grants with { role, copyFrom }. */
export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid payload' }, { status: 400 });
    }

    if ('copyFrom' in body) return copyRolePermissions(body, user);

    const parsed = upsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { role, module, fieldName, canEdit, fields } = parsed.data;
    const entries = fields ?? [{ fieldName: fieldName as string, canEdit: canEdit as boolean }];

    const validRoles = await getValidRoleKeys();
    if (!validRoles.has(role)) {
      return NextResponse.json({ success: false, error: `Unknown role: ${role}` }, { status: 400 });
    }

    for (const entry of entries) {
      const problem = rejectUnknownName(module, entry.fieldName);
      if (problem) return NextResponse.json({ success: false, error: problem }, { status: 400 });
    }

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

    // Compliance trail: one entry per single toggle, one rolled-up entry per
    // batch with the whole list in new_value.
    const granted = entries.filter((e) => e.canEdit).length;
    const single = entries.length === 1 ? entries[0] : null;
    logActionAudit(user, {
      action: 'UPDATE', module: 'settings', recordTable: 'fc_field_permissions',
      recordId: `${role}::${module}`,
      fieldName: single?.fieldName,
      newValue: single ? String(single.canEdit) : JSON.stringify(entries),
      summary: single
        ? `${single.canEdit ? 'Granted' : 'Revoked'} ${role} ${module}.${single.fieldName}`
        : `Updated ${entries.length} ${module} permissions for ${role} (${granted} granted, ${entries.length - granted} revoked)`,
    }).catch((e) => console.error('[field-permissions POST] audit failed:', e));

    return NextResponse.json({ success: true, data: { updated: entries.length } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/**
 * Replace the target role's grants with a copy of the source role's, in one
 * transaction — the target ends up with exactly the source's access, so a
 * half-applied copy can never leave a role with a mixed policy.
 */
async function copyRolePermissions(body: object, user: AuthUser): Promise<NextResponse> {
  const parsed = copySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
  }
  const { role: target, copyFrom: source } = parsed.data;
  if (target === source) {
    return NextResponse.json({ success: false, error: 'Source and target roles must differ' }, { status: 400 });
  }

  const validRoles = await getValidRoleKeys();
  const unknown = [source, target].find((r) => !validRoles.has(r));
  if (unknown) {
    return NextResponse.json({ success: false, error: `Unknown role "${unknown}"` }, { status: 400 });
  }

  await ensureFieldPermissionsTable();
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const removed = await new sql.Request(tx)
      .input('target', sql.VarChar(30), target)
      .query('DELETE FROM fc_field_permissions WHERE role = @target');
    const copied = await new sql.Request(tx)
      .input('target', sql.VarChar(30), target)
      .input('source', sql.VarChar(30), source)
      .query(`
        INSERT INTO fc_field_permissions (role, module, field_name, can_edit)
        SELECT @target, module, field_name, can_edit
        FROM fc_field_permissions WHERE role = @source
      `);
    await tx.commit();

    clearFieldPermissionCache();
    const copiedRows = copied.rowsAffected[0] ?? 0;
    const removedRows = removed.rowsAffected[0] ?? 0;
    logActionAudit(user, {
      action: 'UPDATE', module: 'settings', recordTable: 'fc_field_permissions', recordId: target,
      newValue: JSON.stringify({ copyFrom: source, copied: copiedRows, removed: removedRows }),
      summary: `Replaced ${target} permissions with a copy of ${source} (${copiedRows} granted, ${removedRows} cleared)`,
    }).catch((e) => console.error('[field-permissions copy] audit failed:', e));

    return NextResponse.json({
      success: true,
      data: { copied: copiedRows, removed: removedRows },
    });
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}
