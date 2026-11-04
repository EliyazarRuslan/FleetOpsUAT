import { getReadPool, getPool } from '@/lib/db';

/** The fixed role set baked into code (types/auth.ts, proxy gating, nav
 *  config). Custom roles live in fc_custom_roles on top of these. */
export const BUILT_IN_ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce', 'ccr', 'srt', 'sales_exec',
  'manager', 'asset', 'admin_team', 'qc_lead',
] as const;

const BUILT_IN_SET = new Set<string>(BUILT_IN_ROLES);

export function isBuiltInRole(key: string): boolean {
  return BUILT_IN_SET.has(key);
}

let tableEnsured = false;
/** Self-create fc_custom_roles (admin-defined roles) and fc_hidden_roles
 *  (built-in roles hidden from the admin UI). Idempotent, once per process. */
export async function ensureCustomRolesTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_custom_roles' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_custom_roles (
        id INT IDENTITY(1,1) PRIMARY KEY,
        role_key VARCHAR(30) NOT NULL UNIQUE,
        label NVARCHAR(100) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_hidden_roles' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_hidden_roles (
        role_key VARCHAR(30) NOT NULL PRIMARY KEY,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
  `);
  tableEnsured = true;
}

/** Built-in roles hidden from the admin UI (matrix + role pickers).
 *  Hiding is cosmetic — users holding a hidden role keep their access. */
export async function getHiddenRoleKeys(): Promise<Set<string>> {
  await ensureCustomRolesTable();
  const pool = await getReadPool();
  const result = await pool.request().query('SELECT role_key FROM fc_hidden_roles');
  return new Set<string>(result.recordset.map((r: Record<string, unknown>) => String(r.role_key)));
}

/** All valid role keys — built-in plus custom. Used to validate role
 *  assignments now that roles are no longer a fixed enum. */
export async function getValidRoleKeys(): Promise<Set<string>> {
  await ensureCustomRolesTable();
  const pool = await getReadPool();
  const result = await pool.request().query('SELECT role_key FROM fc_custom_roles');
  const keys = new Set<string>(BUILT_IN_SET);
  for (const r of result.recordset) keys.add(String(r.role_key));
  return keys;
}
