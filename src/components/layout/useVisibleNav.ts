import type { Role } from '@/types/auth';
import { NAV_ITEMS, type NavItem } from './nav-config';

export function useVisibleNav(userRole: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(userRole));
}
