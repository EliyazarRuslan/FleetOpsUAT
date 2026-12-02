/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BasicsArticle } from '../_components/BasicsArticle';
import { PhoneArticle } from '../_components/PhoneArticle';
import { TermList } from '../_components/TermList';
import { EXTRA_SEARCH_ENTRIES, pageSearchEntries } from '../_content/pages';
import { allTerms } from '../_content/glossary';
import { GUIDE_MODULES } from '../_content/registry';
import { buildSearchIndex, searchGuide } from './search';

afterEach(cleanup);

const index = buildSearchIndex(GUIDE_MODULES, [...EXTRA_SEARCH_ENTRIES, ...pageSearchEntries(GUIDE_MODULES)]);
const first = (q: string) => searchGuide(index, q)[0];

describe('guide search covers every page', () => {
  it('finds phone content', () => {
    expect(searchGuide(index, 'job alerts').some((e) => e.path.startsWith('/guide/phone'))).toBe(true);
  });

  it('ranks the Basics recipe for "sign out"', () => {
    expect(first('sign out').path).toMatch(/^\/guide\/basics#how-/);
  });

  it('finds a glossary-extra term on the glossary page', () => {
    expect(first('Early Job').path).toMatch(/^\/guide\/glossary#term-early-job/);
  });
});

describe('search hrefs resolve to ids the pages render', () => {
  const idsOf = (ui: React.ReactElement) => {
    const { container } = render(ui);
    return new Set([...container.querySelectorAll('[id]')].map((el) => el.id));
  };
  const pageHits = (page: string) =>
    index.filter((e) => e.path.startsWith(`/guide/${page}#`)).map((e) => e.path.split('#')[1]);

  it('Basics tour and recipes', () => {
    const ids = idsOf(<BasicsArticle />);
    const hits = pageHits('basics');
    expect(hits.length).toBeGreaterThan(1);
    for (const h of hits) expect(ids.has(h), h).toBe(true);
  });

  it('Phone tour and recipes', () => {
    const ids = idsOf(<PhoneArticle />);
    const hits = pageHits('phone');
    expect(hits.length).toBeGreaterThan(1);
    for (const h of hits) expect(ids.has(h), h).toBe(true);
  });

  it('Glossary extras match TermList ids', () => {
    const ids = idsOf(<TermList terms={allTerms(GUIDE_MODULES)} />);
    const hits = pageHits('glossary');
    expect(hits.length).toBeGreaterThan(1);
    for (const h of hits) expect(ids.has(h), h).toBe(true);
  });
});
