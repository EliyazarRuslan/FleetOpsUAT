// Server-side enforcement of the accident lifecycle actions. The drawer only
// disables the buttons; the PATCH routes call this so a direct API call (or a
// remark / group edit that amounts to a transition) gets the same verdict.
import type { AuthUser, Role } from '@/types/auth';
import { requirePrincipalAction } from '@/server/accessControl';
import { ACCIDENT_ACTION_PERMISSION, type AccidentAction } from '@/lib/accidentCases';

/** Roles the accident routes have always admitted (legacy-mode fallback). */
export const ACCIDENT_ROLES: Role[] = ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'];

/** Throws AuthError(403) unless the user may run every one of `actions`. */
export async function requireAccidentActions(user: AuthUser, actions: readonly AccidentAction[]): Promise<void> {
  await Promise.all([...new Set(actions)].map((action) =>
    requirePrincipalAction(user, 'accidents', ACCIDENT_ACTION_PERMISSION[action], { legacyRoles: ACCIDENT_ROLES })));
}
