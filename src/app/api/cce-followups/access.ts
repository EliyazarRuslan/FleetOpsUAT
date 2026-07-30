// Shared authorization predicates for the CCE follow-ups routes.
// CCE_ROLES / ELEVATED_ROLES are the pre-v2 allowlists these routes enforced;
// they are passed to the accessControl helpers as `legacyRoles`.
import { rolesOf, type AuthUser, type Role } from '@/types/auth';

export const CCE_ROLES: Role[] = ['cce', 'customer_service', 'super_admin', 'branch_manager'];
export const ELEVATED_ROLES: Role[] = ['super_admin', 'branch_manager'];
const OWN_ONLY_ROLES: Role[] = ['cce', 'customer_service'];

/** Elevated across any of the user's roles, not just the primary one. */
export function isElevated(user: AuthUser): boolean {
  return rolesOf(user).some((r) => ELEVATED_ROLES.includes(r));
}

/** Plain CCE-side users see and act on their own follow-ups only; holding an
 *  elevated role as well lifts the restriction. */
export function isOwnRecordsOnly(user: AuthUser): boolean {
  return !isElevated(user) && rolesOf(user).some((r) => OWN_ONLY_ROLES.includes(r));
}
