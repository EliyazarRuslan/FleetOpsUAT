import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { visibleNavItems } from '@/components/layout/useVisibleNav';
import type { GuideModule } from '../_content/types';
import { guideModulesFor } from './access';

const mod = (href: string, title: string): GuideModule => ({
  slug: title.toLowerCase().replace(/\s+/g, '-'),
  href,
  title,
  group: 'today',
  purpose: '',
  whoUsesIt: '',
  tour: [],
  recipes: [],
  terms: [],
  watchOut: [],
});

const modules = [mod('/a', 'A'), mod('/b', 'B'), mod('/c', 'C')];

describe('guideModulesFor', () => {
  it('keeps only visible hrefs, in input order', () => {
    const out = guideModulesFor(modules, new Set(['/c', '/a']), false);
    expect(out.map((m) => m.href)).toEqual(['/a', '/c']);
  });

  it('returns everything when showAll is true', () => {
    expect(guideModulesFor(modules, new Set(), true)).toHaveLength(3);
  });

  it('returns nothing for an empty set without showAll', () => {
    expect(guideModulesFor(modules, new Set(), false)).toEqual([]);
  });

  it('does not mutate its input', () => {
    const copy = [...modules];
    guideModulesFor(modules, new Set(['/a']), true);
    expect(modules).toEqual(copy);
  });

  it('falls back to legacy role lists when the nav API failed', () => {
    const hrefs = new Set(visibleNavItems(NAV_ITEMS, undefined, ['finance']).map((i) => i.href));
    expect(hrefs.has('/incentives')).toBe(true);
    expect(hrefs.has('/management-dashboard')).toBe(true);
    expect(hrefs.has('/settings')).toBe(false);
  });
});
