import type { GuideModule, GuideRecipe, GuideTerm, GuideTourSection } from '../_content/types';
import { uniqueAnchors } from './anchors';

export interface SearchEntry {
  title: string;
  section: string;
  path: string;
  text: string;
  weight: number;
}

const MODULE_WEIGHT = 3;
const SECTION_WEIGHT = 2;
const RECIPE_WEIGHT = 2;
const TERM_WEIGHT = 1;

const link = (path: string, anchor: string) => `${path}#${anchor}`;

/** Tour and recipe entries for one page, deep-linked to the ids the page renders. */
export function contentEntries(
  path: string,
  section: string,
  tour: readonly GuideTourSection[],
  recipes: readonly GuideRecipe[],
): SearchEntry[] {
  const tourIds = uniqueAnchors('tour', tour.map((t) => t.heading));
  const recipeIds = uniqueAnchors('how', recipes.map((r) => r.question));
  return [
    ...tour.map((t, i) => ({
      title: t.heading,
      section,
      path: link(path, tourIds[i]),
      text: t.steps.map((s) => `${s.text} ${s.button ?? ''}`).join(' '),
      weight: SECTION_WEIGHT,
    })),
    ...recipes.map((r, i) => ({
      title: r.question,
      section,
      path: link(path, recipeIds[i]),
      text: `${r.steps.join(' ')} ${r.tip ?? ''}`,
      weight: RECIPE_WEIGHT,
    })),
  ];
}

/** Term entries for a list, deep-linked to the ids TermList renders for that same list. */
export function termEntries(path: string, section: string, terms: readonly GuideTerm[]): SearchEntry[] {
  const ids = uniqueAnchors('term', terms.map((t) => t.term));
  return terms.map((t, i) => ({
    title: t.term,
    section,
    path: link(path, ids[i]),
    text: t.meaning,
    weight: TERM_WEIGHT,
  }));
}

export function buildSearchIndex(
  modules: readonly GuideModule[],
  extra: readonly SearchEntry[],
): SearchEntry[] {
  const entries = modules.flatMap((m): SearchEntry[] => {
    const path = `/guide/${m.slug}`;
    return [
      {
        title: m.title,
        section: 'Module',
        path,
        text: `${m.purpose} ${m.whoUsesIt} ${m.watchOut.join(' ')}`,
        weight: MODULE_WEIGHT,
      },
      ...contentEntries(path, m.title, m.tour, m.recipes),
      ...termEntries(path, m.title, m.terms),
    ];
  });
  return [...entries, ...extra];
}

export function searchGuide(index: readonly SearchEntry[], query: string, limit = 8): SearchEntry[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const scored: { entry: SearchEntry; score: number }[] = [];
  for (const entry of index) {
    const title = entry.title.toLowerCase();
    const haystack = `${title} ${entry.text.toLowerCase()}`;
    if (!tokens.every((t) => haystack.includes(t))) continue;
    const score = tokens.reduce((sum, t) => sum + (title.includes(t) ? 3 : 1), 0) * entry.weight;
    scored.push({ entry, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(0, limit)
    .map((s) => s.entry);
}
