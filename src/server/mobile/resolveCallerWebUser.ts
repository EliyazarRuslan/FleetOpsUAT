import { sql } from '@/lib/db';

type Pool = { request: () => sql.Request };

export type CallerWebUser = {
  id: number;
  full_name: string | null;
  email: string;
  role: string;
  roles: string | null;
};

const RECOVERY_CLAIM_ROLES = new Set([
  'srt',
  'recovery_team',
  'super_admin',
  'branch_manager',
]);
const RECOVERY_VIEW_ROLES = new Set([
  'ccr',
  ...RECOVERY_CLAIM_ROLES,
]);

function callerRoles(user: Pick<CallerWebUser, 'role' | 'roles'>): string[] {
  return [user.role, ...(user.roles ?? '').split(',')]
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean);
}

export function canViewMobileRecoveryPool(user: Pick<CallerWebUser, 'role' | 'roles'>): boolean {
  return callerRoles(user).some((role) => RECOVERY_VIEW_ROLES.has(role));
}

export function canClaimMobileRecovery(user: Pick<CallerWebUser, 'role' | 'roles'>): boolean {
  return callerRoles(user).some((role) => RECOVERY_CLAIM_ROLES.has(role));
}

/**
 * Resolve the web `users` row for a mobile caller.
 *
 * Exact email match first. CCR/SRT phones sometimes still hold a twin login on
 * the old goldbell.com.sg domain while the web identity is @gbcr.com.sg (or
 * the reverse during cutover) — fall back to matching the local-part
 * (e.g. ccr_1634) so Accept / Assign still find the web row.
 */
export async function resolveMobileCallerWebUser(
  pool: Pool,
  email: string,
): Promise<CallerWebUser | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const exact = await pool
    .request()
    .input('email', sql.NVarChar(255), normalized)
    .query<CallerWebUser>(
      'SELECT TOP 1 id, full_name, email, role, roles FROM users WHERE LOWER(email) = @email',
    );
  if (exact.recordset[0]) return exact.recordset[0];

  const at = normalized.indexOf('@');
  const local = at > 0 ? normalized.slice(0, at) : '';
  if (local.length < 2) return null;

  const loose = await pool
    .request()
    .input('local', sql.NVarChar(255), local)
    .query<CallerWebUser>(`
      SELECT TOP 1 id, full_name, email, role, roles
      FROM users
      WHERE LOWER(LEFT(email, NULLIF(CHARINDEX('@', email), 0) - 1)) = @local
      ORDER BY CASE
        WHEN role = 'srt' OR ',' + COALESCE(roles, '') + ',' LIKE '%,srt,%' THEN 0
        ELSE 1
      END, id
    `);
  return loose.recordset[0] ?? null;
}
