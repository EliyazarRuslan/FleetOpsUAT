import { useQuery } from '@tanstack/react-query';
import type { Role } from '@/types/auth';
import { NAV_ITEMS, type NavItem } from './nav-config';

/**
 * Returns nav items accessible by any of the user's roles (union semantics).
 * Two sources combine additively:
 * - the hardcoded per-item role lists in nav-config (built-in roles)
 * - Module Access matrix grants (nav_access, via /api/me/nav) — the only
 *   path for admin-created custom roles to see modules
 */
export function useVisibleNav(userRoles: Role[]): NavItem[] {
  const { data } = useQuery<{ success: boolean; data: string[] }>({
    queryKey: ['me-nav'],
    queryFn: async () => {
      const res = await fetch('/api/me/nav');
      if (!res.ok) throw new Error('Failed to load nav access');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  const granted = new Set(data?.success ? data.data : []);

  const held = new Set(userRoles);
  return NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.some((r) => held.has(r)) || granted.has(item.href),
  );
}
