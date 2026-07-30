import { getReadPool, getPool } from '@/lib/db';
import { MODULE_READ_FIELD, MODULE_CREATE_FIELD } from '@/lib/fieldPermissionCatalog';
import { POLICY_ROLE, POLICY_MODULE, POLICY_V2_FIELD } from '@/lib/accessCatalog/types';

/** Cache permissions in memory for 60s to avoid DB hit on every PATCH */
let cache: { data: Map<string, boolean>; expires: number } | null = null;

let tableEnsured = false;
/** Self-create fc_field_permissions — the table has no migration script and
 *  every reader/writer throws if it's absent. Idempotent, once per process. */
export async function ensureFieldPermissionsTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_field_permissions' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_field_permissions (
        role VARCHAR(30) NOT NULL,
        module VARCHAR(50) NOT NULL,
        field_name VARCHAR(100) NOT NULL,
        can_edit BIT NOT NULL DEFAULT 0,
        CONSTRAINT PK_fc_field_permissions PRIMARY KEY (role, module, field_name)
      );
    END
  `);
  tableEnsured = true;
}

async function loadPermissions(): Promise<Map<string, boolean>> {
  if (cache && cache.expires > Date.now()) return cache.data;

  await ensureFieldPermissionsTable();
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

/** The loaded permission map (role::module::field → can_edit), for callers
 *  that evaluate several checks in one request (accessControl service). */
export async function getPermissionMap(): Promise<Map<string, boolean>> {
  return loadPermissions();
}

/** Access Control v2 mode: ON once the seed writes the policy marker row.
 *  Legacy mode (no marker) keeps today's allow-by-default module/action
 *  behaviour; v2 flips module view/create and sensitive actions to
 *  deny-by-default. Rollback = delete the marker row. */
export function isPolicyV2(perms: Map<string, boolean>): boolean {
  return perms.get(`${POLICY_ROLE}::${POLICY_MODULE}::${POLICY_V2_FIELD}`) === true;
}

export async function getPolicyV2(): Promise<boolean> {
  return isPolicyV2(await loadPermissions());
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

/**
 * Union verdict for one role::module::field triple across held roles:
 * true when any role grants, false when only explicit denies exist,
 * undefined when no rows exist (caller applies the mode default).
 */
export function explicitVerdict(
  perms: Map<string, boolean>, roles: string[], module: string, fieldName: string,
): boolean | undefined {
  let sawDeny = false;
  for (const role of roles) {
    const v = perms.get(`${role}::${module}::${fieldName}`);
    if (v === true) return true;
    if (v === false) sawDeny = true;
  }
  return sawDeny ? false : undefined;
}

/**
 * Module-level flag backed by a sentinel row (role::module::__module__ or
 * ::__create__). Legacy mode is default-ALLOW (explicit deny revokes) so
 * existing behaviour holds until the v2 seed runs; v2 mode is
 * deny-by-default like field edits.
 */
async function moduleFlag(roleOrRoles: string | string[], module: string, sentinel: string): Promise<boolean> {
  const roles = toRoles(roleOrRoles);
  if (roles.includes('super_admin')) return true;

  const perms = await loadPermissions();
  const verdict = explicitVerdict(perms, roles, module, sentinel);
  if (verdict !== undefined) return verdict;
  return !isPolicyV2(perms);
}

/** Can the user READ this module's data? (default allow; admin-revocable) */
export async function canViewModule(roleOrRoles: string | string[], module: string): Promise<boolean> {
  return moduleFlag(roleOrRoles, module, MODULE_READ_FIELD);
}

/** Can the user CREATE records in this module? (default allow; admin-revocable) */
export async function canCreateInModule(roleOrRoles: string | string[], module: string): Promise<boolean> {
  return moduleFlag(roleOrRoles, module, MODULE_CREATE_FIELD);
}

/** Clear cache (call after permission changes) */
export function clearFieldPermissionCache(): void {
  cache = null;
}
