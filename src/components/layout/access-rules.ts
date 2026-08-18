import type { Role } from '@/types/auth';
import { ALL_NAV_HREFS } from '@/lib/accessCatalog';

/**
 * Route-level access rules for the dashboard shell, as pure functions so the
 * legacy/v2 split is testable. Rendered by AccessGuard; the security boundary
 * is the per-route API gate, not this.
 */

/** Every href the policy can grant. A route outside this set (nested detail
 *  pages resolve to their top-level segment) is not module-gated. */
export const GUARDED_HREFS = new Set(ALL_NAV_HREFS);

/**
 * Pre-v2 route guard, moved out of `ROLE_PROTECTED_PATHS` in src/proxy.ts so
 * the proxy stops hardcoding role literals that custom roles can never
 * satisfy. Replicated verbatim so legacy-mode access does not loosen ahead of
 * the v2 flip. '/settings' and '/data-load' stay in the proxy — super_admin
 * only under both modes.
 */
export const LEGACY_ROLE_PATHS: Record<string, Role[]> = {
  '/analytics': ['super_admin', 'branch_manager', 'finance'],
  '/traffic': ['super_admin', 'branch_manager', 'traffic_controller'],
  '/workshop': ['super_admin', 'branch_manager', 'workshop_staff'],
  '/wash-jobs': ['super_admin', 'branch_manager', 'wash_vendor'],
  '/recoveries': ['super_admin', 'branch_manager', 'recovery_team'],
  '/recovery-completed': ['super_admin', 'branch_manager', 'recovery_team'],
};

/** '/fleet/SBA1234X/keys' → '/fleet'. Modules are gated per top-level route. */
export function topLevelHref(pathname: string): string {
  const segment = pathname.split('/')[1];
  return segment ? `/${segment}` : '/';
}

interface DenyInput {
  pathname: string;
  mode: 'legacy' | 'v2' | undefined;
  /** Granted hrefs from GET /api/me/nav. */
  granted: string[];
  roles: Role[];
}

/**
 * Whether the current route must render the no-access panel instead of the
 * page. v2 consults the policy grants only; legacy replicates the old proxy
 * role map.
 */
export function isRouteDenied({ pathname, mode, granted, roles }: DenyInput): boolean {
  const href = topLevelHref(pathname);
  if (mode === 'v2') {
    return GUARDED_HREFS.has(href) && !granted.includes(href);
  }
  const allowed = LEGACY_ROLE_PATHS[href];
  if (!allowed) return false;
  return !roles.some((r) => allowed.includes(r));
}
