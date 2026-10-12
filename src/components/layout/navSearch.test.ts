import { describe, expect, it } from 'vitest';
import { groupNavItems, visibleGroups } from './navSearch';
import { NAV_ITEMS, type NavItem } from './nav-config';

const items: NavItem[] = [
  { href: '/fleet', label: 'Fleet', icon: 'a', group: 'fleet' },
  { href: '/workshop', label: 'Workshop', icon: 'b', group: 'today' },
  { href: '/settings', label: 'Settings', icon: 'c', group: 'admin' },
];

describe('groupNavItems', () => {
  it('groups by nav group and filters by a trimmed, case-insensitive query', () => {
    expect(groupNavItems(items, '').today?.map((i) => i.href)).toEqual(['/workshop']);
    const hits = groupNavItems(items, ' WORK ');
    expect(Object.keys(hits)).toEqual(['today']);
  });
});

describe('visibleGroups', () => {
  it('lists only non-empty groups in sidebar order', () => {
    expect(visibleGroups(groupNavItems(items, ''))).toEqual(['today', 'fleet', 'admin']);
    expect(visibleGroups(groupNavItems(items, 'zzz'))).toEqual([]);
  });
});

describe('nav icons', () => {
  it('gives every page a distinct icon', () => {
    // Fingerprint ignores spacing and signs, so near-copies of a glyph count as the same icon.
    const icons = NAV_ITEMS.map((i) => i.icon.replace(/[\s-]/g, ''));
    expect(new Set(icons).size).toBe(icons.length);
  });
  it('gives every page a non-empty icon', () => {
    expect(NAV_ITEMS.every((i) => i.icon.length > 0)).toBe(true);
  });
});
