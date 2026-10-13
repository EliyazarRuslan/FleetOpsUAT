import { createHmac } from 'node:crypto';
import { getReadPool, sql } from '@/lib/db';
import { getWebJwtSecret } from '@/lib/jwt-secrets';
import { parseRolesCsv, type AuthUser, type Role } from '@/types/auth';

export interface SessionAccount {
  id: number; email: string; role: Role; roles: string | null; branch_id: number | null;
  status: string; password_hash: string; must_change_password: boolean;
  locked_until: Date | null;
  /** Curated display name — the name master for linked mobile accounts. */
  full_name?: string | null;
}
const columns = 'id, email, role, roles, branch_id, status, password_hash, must_change_password, locked_until, full_name';
export async function getSessionAccount(id: number): Promise<SessionAccount | null> {
  const pool = await getReadPool();
  const result = await pool.request().input('id', sql.Int, id).query<SessionAccount>(`SELECT ${columns} FROM users WHERE id = @id`);
  return result.recordset[0] ?? null;
}
export async function getLinkedWebAccount(email: string): Promise<SessionAccount | null> {
  const pool = await getReadPool();
  const result = await pool.request().input('email', sql.NVarChar(255), email.trim().toLowerCase())
    .query<SessionAccount>(`SELECT ${columns} FROM users WHERE email = @email`);
  return result.recordset[0] ?? null;
}
/**
 * The one server identity source. `fullName` is the curated display name so
 * name columns (`user_name`, `*_by_name`) get a person, not an email; `email`
 * stays the identity value for columns that are meant to hold an email.
 */
export function accountPrincipal(row: SessionAccount): AuthUser {
  const fullName = row.full_name?.trim();
  return {
    userId: row.id, email: row.email, role: row.role, roles: parseRolesCsv(row.roles, row.role), branchId: row.branch_id,
    ...(fullName ? { fullName } : {}),
  };
}
/** A keyed fingerprint permits revocation without exposing password hashes in JWTs. */
export function credentialVersion(...credentials: string[]): string {
  return createHmac('sha256', getWebJwtSecret()).update(JSON.stringify(credentials)).digest('base64url');
}
export function currentMobileRole(account: SessionAccount | null, mobileRole: string): string {
  if (!account) return mobileRole;
  const roles = parseRolesCsv(account.roles, account.role);
  if (roles.includes('super_admin')) return 'super_admin';
  if (roles.includes('branch_manager')) return 'branch_manager';
  return ['super_admin', 'branch_manager'].includes(mobileRole) ? 'FIELD_OFFICER' : mobileRole;
}

const MOBILE_WEB_ROLES = new Set([
  'ccr',
  'srt',
  'driver',
  'recovery_team',
  'inspector',
  'super_admin',
  'branch_manager',
]);

/** Web-linked accounts are deny-by-default for the mobile application. */
export function canAccessMobileApp(account: SessionAccount): boolean {
  return (
    account.status === 'active' &&
    parseRolesCsv(account.roles, account.role).some((role) => MOBILE_WEB_ROLES.has(role))
  );
}
