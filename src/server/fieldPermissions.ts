import { getReadPool, sql } from '@/lib/db';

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

/**
 * Check if a role can edit a specific field in a module.
 * Returns true if:
 * - Role is super_admin (bypass all checks)
 * - Permission entry exists and can_edit = true
 * Returns false if:
 * - No permission entry exists (deny by default)
 * - Permission entry exists and can_edit = false
 */
export async function canEditField(role: string, module: string, fieldName: string): Promise<boolean> {
  // super_admin can always edit
  if (role === 'super_admin') return true;

  const perms = await loadPermissions();
  const key = `${role}::${module}::${fieldName}`;

  // If no explicit permission set, deny by default
  if (!perms.has(key)) return false;

  return perms.get(key) === true;
}

/**
 * Filter fields object to only include fields the user's role can edit.
 * Returns filtered fields + list of denied fields.
 */
export async function filterEditableFields(
  role: string,
  module: string,
  fields: Record<string, string>,
  fieldMap: Record<string, string>,
): Promise<{ allowed: Record<string, string>; denied: string[] }> {
  if (role === 'super_admin') return { allowed: fields, denied: [] };

  const perms = await loadPermissions();
  const allowed: Record<string, string> = {};
  const denied: string[] = [];

  for (const [key, value] of Object.entries(fields)) {
    if (!fieldMap[key]) continue; // not a valid field
    const permKey = `${role}::${module}::${key}`;
    if (perms.has(permKey) && perms.get(permKey)) {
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
