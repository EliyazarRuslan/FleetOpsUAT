import { getReadPool } from '@/lib/db';

/** Cache permissions in memory for 60s to avoid DB hit on every PATCH */
let cache: { data: Map<string, boolean>; expires: number } | null = null;

async function loadPermissions(): Promise<Map<string, boolean>> {
  if (cache && cache.expires > Date.now()) return cache.data;

  const pool = await getReadPool();
  const result = await pool.request().query('SELECT role, module, field_name, can_edit FROM fc_field_permissions');

  const map = new Map<string, boolean>();
  for (const r of result.recordset) {
    // key: role::module::field
    map.set(`${r.role}::${r.module}::${r.field_name}`, !!r.can_edit);
  }

  cache = { data: map, expires: Date.now() + 60_000 };
  return map;
}

/** Normalise a single role or a multi-role array into a role list. */
function toRoles(roleOrRoles: string | string[]): string[] {
  return Array.isArray(roleOrRoles) ? roleOrRoles : [roleOrRoles];
}

/**
 * Check if a user (single role or multi-role) can edit a specific field in a
 * module. Union semantics — ANY held role granting the field allows the edit,
 * matching requireRole's union across roles.
 * Returns true if:
 * - Any role is super_admin (bypass all checks)
 * - A permission entry exists for any role with can_edit = true
 * Returns false if:
 * - No permission entry exists for any role (deny by default)
 * - All existing entries have can_edit = false
 */
export async function canEditField(roleOrRoles: string | string[], module: string, fieldName: string): Promise<boolean> {
  const roles = toRoles(roleOrRoles);
  // super_admin can always edit
  if (roles.includes('super_admin')) return true;

  const perms = await loadPermissions();
  // If no explicit permission set for any held role, deny by default
  return roles.some((role) => perms.get(`${role}::${module}::${fieldName}`) === true);
}

/**
 * Filter fields object to only include fields the user's roles can edit
 * (union across roles). Returns filtered fields + list of denied fields.
 */
export async function filterEditableFields(
  roleOrRoles: string | string[],
  module: string,
  fields: Record<string, string>,
  fieldMap: Record<string, string>,
): Promise<{ allowed: Record<string, string>; denied: string[] }> {
  const roles = toRoles(roleOrRoles);
  if (roles.includes('super_admin')) return { allowed: fields, denied: [] };

  const perms = await loadPermissions();
  const allowed: Record<string, string> = {};
  const denied: string[] = [];

  for (const [key, value] of Object.entries(fields)) {
    if (!fieldMap[key]) continue; // not a valid field
    if (roles.some((role) => perms.get(`${role}::${module}::${key}`) === true)) {
      allowed[key] = value;
    } else {
      denied.push(key);
    }
  }

  return { allowed, denied };
}

/** Clear cache (call after permission changes) */
export function clearFieldPermissionCache(): void {
  cache = null;
}
