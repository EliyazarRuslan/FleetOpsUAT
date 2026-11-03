'use client';

import { useQuery } from '@tanstack/react-query';

export const MANAGE_VENDOR_LOGINS = 'vendors:manage-users';
/** Mirrors the API's legacyRoles (src/app/api/workshop/vendors/[id]/users/shared.ts). */
const LEGACY_ROLES = ['super_admin', 'admin_team'];

/**
 * Whether to show Workshop → Vendors. Unlike most buttons this hides rather
 * than greys out, and it is closed while unknown: in v2 mode the permission
 * API lists the actions; in legacy mode (actions null) the route's legacy
 * allowlist decides, so mirror it from the user's roles.
 */
export function canManageVendorLogins(actions: string[] | null | undefined, roles: readonly string[]): boolean {
  if (roles.includes('super_admin')) return true;
  if (Array.isArray(actions)) return actions.includes(MANAGE_VENDOR_LOGINS);
  if (actions === null) return roles.some((r) => LEGACY_ROLES.includes(r));
  return false;
}

interface PermissionsPayload {
  success?: boolean;
  data?: { modules?: Record<string, { actions: string[] | null }> };
}
interface MePayload {
  data?: { role?: string; roles?: string[] };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}`);
  return res.json() as Promise<T>;
}

/** Same query keys as useModulePermissions / the Settings page, so the cache is shared. */
export function useCanManageVendorLogins(): boolean {
  const perms = useQuery<PermissionsPayload>({
    queryKey: ['me-permissions'],
    queryFn: () => getJson('/api/me/permissions'),
    staleTime: 60_000,
  });
  const me = useQuery<MePayload>({
    queryKey: ['auth-me'],
    queryFn: () => getJson('/api/auth/me'),
    staleTime: 5 * 60_000,
  });
  const mod = perms.data?.success ? perms.data.data?.modules?.workshop : undefined;
  const roles = me.data?.data?.roles ?? (me.data?.data?.role ? [me.data.data.role] : []);
  return canManageVendorLogins(mod?.actions, roles);
}
