import { contentEntries, termEntries, type SearchEntry } from '../_lib/search';
import { BASICS, BASICS_RECIPES } from './basics';
import { allTerms, GLOSSARY_EXTRA } from './glossary';
import { PHONE_RECIPES, PHONE_TOUR } from './phone';
import type { GuideModule } from './types';

export interface GuidePage {
  slug: string;
  path: string;
  title: string;
  blurb: string;
}

export const WELCOME_PAGE: GuidePage = { slug: '', path: '/guide', title: 'Welcome', blurb: 'Start here: what FleetOps is and your first day.' };
export const BASICS_PAGE: GuidePage = { slug: 'basics', path: '/guide/basics', title: 'Basics', blurb: 'Signing in, the menu, filters, search and saving.' };
export const PHONE_PAGE: GuidePage = { slug: 'phone', path: '/guide/phone', title: 'Phone app', blurb: 'Using FleetOps on your phone in the field.' };
export const GLOSSARY_PAGE: GuidePage = { slug: 'glossary', path: '/guide/glossary', title: 'Glossary', blurb: 'Short meanings for the words you will hear.' };

/** Non-module guide pages, searchable alongside the modules. */
export const EXTRA_SEARCH_ENTRIES: readonly SearchEntry[] = [WELCOME_PAGE, BASICS_PAGE, PHONE_PAGE, GLOSSARY_PAGE].map((p) => ({
  title: p.title,
  section: 'Guide',
  path: p.path,
  text: p.blurb,
  weight: 3,
}));

/**
 * Searchable entries for the Basics and Phone pages, and the Glossary's own words.
 * Glossary hits use the ids the glossary page renders (its letter group, in A-Z order).
 */
export function pageSearchEntries(modules: readonly GuideModule[]): SearchEntry[] {
  const all = allTerms(modules);
  const ids = termEntries(GLOSSARY_PAGE.path, 'Glossary', all);
  const extra = new Set(GLOSSARY_EXTRA.map((t) => t.term));
  return [
    ...contentEntries(BASICS_PAGE.path, 'Basics', BASICS, BASICS_RECIPES),
    ...contentEntries(PHONE_PAGE.path, 'Phone app', PHONE_TOUR, PHONE_RECIPES),
    ...ids.filter((e) => extra.has(e.title)),
  ];
}
