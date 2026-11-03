import type { NavItem } from '../nav-config';

export const MAX_RESULTS = 8;

/** Case-insensitive label match; prefix matches rank first, nav order otherwise. */
export function filterPages(items: NavItem[], query: string): NavItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches = items.filter((item) => item.label.toLowerCase().includes(q));
  const prefix = matches.filter((item) => item.label.toLowerCase().startsWith(q));
  const rest = matches.filter((item) => !item.label.toLowerCase().startsWith(q));
  return [...prefix, ...rest].slice(0, MAX_RESULTS);
}
