export type Role =
  | 'super_admin'
  | 'branch_manager'
  | 'customer_service'
  | 'rental_officer'
  | 'inspector'
  | 'driver'
  | 'finance'
  | 'recovery_team'
  | 'traffic_controller'
  | 'workshop_staff'
  | 'wash_vendor'
  | 'cce'
  | 'ccr'
  | 'srt'
  | 'sales_exec'
  | 'manager'
  | 'asset'
  | 'admin_team'
  | 'qc_lead';

export interface AuthUser {
  userId: number;
  email: string;
  /** Primary role (first of `roles`). Kept for backward compatibility. */
  role: Role;
  /** All roles the user holds. Access is the union across these. */
  roles?: Role[];
  branchId: number | null;
  /** Curated display name (users.full_name) when set. Use for name columns and UI; never as an identity key. */
  fullName?: string;
}

/** All roles for a user, tolerant of legacy single-role tokens. */
export function rolesOf(user: { role: Role; roles?: Role[] }): Role[] {
  return user.roles && user.roles.length > 0 ? user.roles : [user.role];
}

/** Parse a CSV roles string (DB `users.roles`) into a clean Role[]. */
export function parseRolesCsv(csv: string | null | undefined, fallback: Role): Role[] {
  const list = (csv ?? '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean) as Role[];
  return list.length > 0 ? list : [fallback];
}

