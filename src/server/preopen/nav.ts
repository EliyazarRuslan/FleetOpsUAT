// The /pre-open sidebar href as GET /api/me/nav answers it (HARD RULE 4: flag
// off or schema absent = no nav item). The client's NAV_ITEMS entry is built
// from the public flag alone and cannot see the schema, so it is server-gated:
// shown only when this list carries the href (see NavItem.serverGated).
import { PREOPEN_VIEW_ROLES } from '@/lib/preopen/permissions';
import type { Role } from '@/types/auth';
import { preopenSurfaceOn } from './surface';

export const PREOPEN_NAV_HREF = '/pre-open';

/** The legacy nav item's roles (nav-config): the spec view roles plus super_admin. */
const LEGACY_NAV_ROLES: ReadonlySet<Role> = new Set<Role>(['super_admin', ...PREOPEN_VIEW_ROLES]);

/** A failed probe hides the item (logged) rather than failing every other nav href. */
async function surfaceOnForNav(): Promise<boolean> {
  try {
    return await preopenSurfaceOn();
  } catch (error) {
    console.error('[preopen] nav schema probe failed:', error);
    return false;
  }
}

/**
 * `hrefs` with the pre-open surface applied. Surface off: /pre-open dropped
 * (no read at all with the flag off). Surface on: kept as granted, and in
 * legacy mode (`legacyRoles` given) added for the nav item's roles, which the
 * client no longer applies to a server-gated item on its own.
 */
export async function preopenNavHrefs(hrefs: readonly string[], legacyRoles: readonly Role[] | null): Promise<string[]> {
  if (!(await surfaceOnForNav())) return hrefs.filter((h) => h !== PREOPEN_NAV_HREF);
  const viaRoles = legacyRoles?.some((r) => LEGACY_NAV_ROLES.has(r)) ?? false;
  return viaRoles && !hrefs.includes(PREOPEN_NAV_HREF) ? [...hrefs, PREOPEN_NAV_HREF] : [...hrefs];
}
