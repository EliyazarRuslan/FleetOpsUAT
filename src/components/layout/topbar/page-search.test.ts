import { describe, expect, it } from 'vitest';
import { filterPages, MAX_RESULTS } from './page-search';
import type { NavItem } from '../nav-config';

const items: NavItem[] = [
  { href: '/recoveries', label: 'Recovery & Breakdown', icon: '' },
  { href: '/breakdown-roster', label: 'Breakdown Roster', icon: '' },
  { href: '/fleet', label: 'Fleet', icon: '' },
];

describe('filterPages', () => {
  it('returns nothing for a blank query', () => {
    expect(filterPages(items, '   ')).toEqual([]);
  });
  it('matches case-insensitively and ranks prefix matches first', () => {
    expect(filterPages(items, ' BREA ').map((i) => i.href)).toEqual(['/breakdown-roster', '/recoveries']);
  });
  it('caps results', () => {
    const many = Array.from({ length: 20 }, (_, n) => ({ href: `/p${n}`, label: `Page ${n}`, icon: '' }));
    expect(filterPages(many, 'page')).toHaveLength(MAX_RESULTS);
  });
});
