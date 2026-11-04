import { describe, expect, it } from 'vitest';
import type { NavItem } from './nav-config';
import { visibleNavItems } from './useVisibleNav';

const item = (href: string, over: Partial<NavItem> = {}): NavItem => ({ href, label: href, icon: 'M0 0', group: 'fleet', ...over });
const FLEET = item('/fleet');
const CHECKS = item('/vehicle-checks', { roles: ['cce'] });
const PREOPEN = item('/pre-open', { roles: ['super_admin', 'cce'], serverGated: true });
const ITEMS = [FLEET, CHECKS, PREOPEN];
const hrefs = (items: NavItem[]) => items.map((i) => i.href);

describe('visibleNavItems — server-gated items (Pre-Open QC, HARD RULE 4)', () => {
  it('legacy: a server-gated item needs the server to list it, whatever the roles', () => {
    expect(hrefs(visibleNavItems(ITEMS, { success: true, data: [], mode: 'legacy' }, ['cce']))).toEqual(['/fleet', '/vehicle-checks']);
    expect(hrefs(visibleNavItems(ITEMS, { success: true, data: ['/pre-open'], mode: 'legacy' }, ['cce']))).toEqual(ITEMS.map((i) => i.href));
  });

  it('first paint (nothing loaded yet or a failed load) never shows a server-gated item', () => {
    expect(hrefs(visibleNavItems(ITEMS, undefined, ['super_admin']))).toEqual(['/fleet']);
    expect(hrefs(visibleNavItems(ITEMS, { success: false, data: ['/pre-open'] }, ['cce']))).toEqual(['/fleet', '/vehicle-checks']);
  });

  it('v2: the granted hrefs only, as before', () => {
    expect(hrefs(visibleNavItems(ITEMS, { success: true, data: ['/vehicle-checks'], mode: 'v2' }, ['cce']))).toEqual(['/vehicle-checks']);
    expect(hrefs(visibleNavItems(ITEMS, { success: true, data: ['/pre-open'], mode: 'v2' }, []))).toEqual(['/pre-open']);
  });

  it('items that are not server-gated keep the legacy union (roles ∪ nav_access)', () => {
    expect(hrefs(visibleNavItems([FLEET, CHECKS], { success: true, data: ['/vehicle-checks'], mode: 'legacy' }, []))).toEqual(['/fleet', '/vehicle-checks']);
    expect(hrefs(visibleNavItems([FLEET, CHECKS], undefined, ['cce']))).toEqual(['/fleet', '/vehicle-checks']);
  });
});
