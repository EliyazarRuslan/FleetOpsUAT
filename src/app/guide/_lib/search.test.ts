import { describe, expect, it } from 'vitest';
import type { GuideModule } from '../_content/types';
import { buildSearchIndex, searchGuide, type SearchEntry } from './search';

const entry = (title: string, text = '', weight = 1): SearchEntry => ({
  title,
  section: 'S',
  path: '/guide/x',
  text,
  weight,
});

const idx = [
  entry('Wait List', 'vehicles waiting for a slot', 2),
  entry('Slots', 'the wait list shows here', 2),
  entry('Fleet', 'all vehicles', 2),
];

describe('searchGuide', () => {
  it('ranks a title hit first', () => {
    expect(searchGuide(idx, 'wait list')[0].title).toBe('Wait List');
  });

  it('requires every token to match', () => {
    expect(searchGuide(idx, 'wait fleet')).toEqual([]);
  });

  it('is safe with regex characters', () => {
    expect(searchGuide(idx, '(')).toEqual([]);
    expect(searchGuide(idx, '*')).toEqual([]);
    expect(searchGuide(idx, '\\')).toEqual([]);
  });

  it('returns nothing for an empty query', () => {
    expect(searchGuide(idx, '')).toEqual([]);
    expect(searchGuide(idx, '   ')).toEqual([]);
  });

  it('respects the limit, defaulting to 8', () => {
    const many = Array.from({ length: 12 }, (_, i) => entry(`Item ${i}`));
    expect(searchGuide(many, 'item', 3)).toHaveLength(3);
    expect(searchGuide(many, 'item')).toHaveLength(8);
  });

  it('breaks ties by title', () => {
    const tied = [entry('B thing'), entry('A thing')];
    expect(searchGuide(tied, 'thing').map((e) => e.title)).toEqual(['A thing', 'B thing']);
  });
});

describe('buildSearchIndex', () => {
  it('indexes modules, tour sections, recipes and terms plus extras', () => {
    const m: GuideModule = {
      slug: 'fleet',
      href: '/fleet',
      title: 'Fleet',
      group: 'fleet',
      purpose: 'See vehicles',
      whoUsesIt: 'Everyone',
      tour: [{ heading: 'The list', shot: { id: 's', kind: 'desktop', alt: '', marks: [] }, steps: [{ text: 'Tap here', button: 'Save' }] }],
      recipes: [{ question: 'How do I find a plate?', steps: ['Type it'] }],
      terms: [{ term: 'RTR', meaning: 'Ready to rent' }],
      watchOut: [],
    };
    const out = buildSearchIndex([m], [entry('Welcome')]);
    expect(out.map((e) => e.title)).toEqual(['Fleet', 'The list', 'How do I find a plate?', 'RTR', 'Welcome']);
    expect(out[0].path).toBe('/guide/fleet');
  });
});
