import { GROUP_ORDER, type NavGroup, type NavItem } from './nav-config';

export type GroupedNav = Partial<Record<NavGroup, NavItem[]>>;

/** Nav items bucketed by group, keeping those whose label matches `query` (trimmed, case-insensitive). */
export function groupNavItems(items: readonly NavItem[], query: string): GroupedNav {
  const q = query.trim().toLowerCase();
  const hits = items.filter((item) => item.label.toLowerCase().includes(q));
  const entries = GROUP_ORDER
    .map((group) => [group, hits.filter((item) => item.group === group)] as const)
    .filter(([, list]) => list.length > 0);
  return Object.fromEntries(entries) as GroupedNav;
}

/** Groups that have at least one item, in sidebar order. */
export function visibleGroups(grouped: GroupedNav): NavGroup[] {
  return GROUP_ORDER.filter((group) => (grouped[group]?.length ?? 0) > 0);
}
