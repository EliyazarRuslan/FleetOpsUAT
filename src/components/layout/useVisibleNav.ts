import { useQuery } from '@tanstack/react-query';
import type { Role } from '@/types/auth';
import { NAV_ITEMS, type NavItem } from './nav-config';

export interface NavAccess {
  success: boolean;
  data: string[];
  /** 'v2' once the `__policy__` marker row is seeded, 'legacy' until then. */
  mode?: 'legacy' | 'v2';
}

/**
 * Shared react-query entry for GET /api/me/nav — one fetch feeds both the
 * sidebar (useVisibleNav) and the page guard (AccessGuard).
 */
export function useNavAccess() {
  return useQuery<NavAccess>({
    queryKey: ['me-nav'],
    queryFn: async () => {
      const res = await fetch('/api/me/nav');
      if (!res.ok) throw new Error('Failed to load nav access');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Nav items the current user may see.
 *
 * - v2 mode: the granted hrefs from /api/me/nav are the only source of truth
 *   (fc_field_permissions, deny-by-default). The hardcoded nav-config role
 *   lists are ignored; super_admin is covered by the API returning every href.
 * - legacy mode: the pre-v2 union — hardcoded per-item role lists ∪ nav_access
 *   grants, the only path for admin-created custom roles to see a module.
 */
export function useVisibleNav(userRoles: Role[]): NavItem[] {
  const { data } = useNavAccess();
  return visibleNavItems(NAV_ITEMS, data, userRoles);
}

/** Pure core of useVisibleNav (see its doc). A server-gated item needs /api/me/nav to list it, in every mode. */
export function visibleNavItems(items: readonly NavItem[], data: NavAccess | undefined, userRoles: readonly Role[]): NavItem[] {
  const granted = new Set(data?.success ? data.data : []);

  if (data?.success && data.mode === 'v2') {
    return items.filter((item) => granted.has(item.href));
  }

  // Legacy — and the first paint before /api/me/nav resolves, where the wider
  // legacy union avoids a sidebar that pops items in. Pages are guarded
  // separately (AccessGuard) and every API enforces server-side regardless.
  const held = new Set(userRoles);
  return items.filter((item) => (item.serverGated
    ? granted.has(item.href)
    : !item.roles || item.roles.some((r) => held.has(r)) || granted.has(item.href)));
}
