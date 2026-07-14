import type { Role } from '@/types/auth';
import { NAV_ITEMS, type NavItem } from './nav-config';

/** Returns nav items accessible by any of the user's roles (union semantics). */
export function useVisibleNav(userRoles: Role[]): NavItem[] {
  const held = new Set(userRoles);
  return NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.some((r) => held.has(r)),
  );
}
