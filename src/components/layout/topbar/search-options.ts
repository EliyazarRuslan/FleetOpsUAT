import type { NavItem } from '../nav-config';
import {
  SEARCH_ENTITIES, SEARCH_MIN_CHARS, normalizeSearchQuery, type SearchEntity, type SearchHit,
} from '@/lib/search/constants';
import { filterPages, MAX_RESULTS } from './page-search';
import type { RecordSearchState } from './useRecordSearch';

/** Page matches shown once record search is in play, so records fit below. */
export const PAGES_WITH_RECORDS = 4;

export type SearchOption =
  | { kind: 'page'; key: string; label: string; href: string }
  | { kind: 'record'; key: string; hit: SearchHit }
  | { kind: 'retry'; key: 'retry' };

export interface OptionGroup {
  key: 'pages' | SearchEntity | 'status';
  label: string;
  options: SearchOption[];
}

export const RETRY_LABEL = 'Couldn’t search records — Retry';

type RecordView = Pick<RecordSearchState, 'status' | 'groups' | 'failed' | 'settledQuery'>;

/** Record groups only ever belong to the query they were settled for. */
export function recordsAreCurrent(rec: RecordView, query: string): boolean {
  const q = normalizeSearchQuery(query);
  return q.length >= SEARCH_MIN_CHARS && rec.settledQuery === q;
}

function recordGroups(rec: RecordView, query: string): OptionGroup[] {
  if (!recordsAreCurrent(rec, query) || rec.status === 'error' || rec.status === 'idle') return [];
  const order = (e: SearchEntity) => SEARCH_ENTITIES.indexOf(e);
  const hasExact = (hits: SearchHit[]) => hits.some((h) => h.match === 'exact');
  return [...rec.groups]
    .filter((g) => SEARCH_ENTITIES.includes(g.entity) && g.hits.length > 0)
    .sort((a, b) => Number(hasExact(b.hits)) - Number(hasExact(a.hits)) || order(a.entity) - order(b.entity))
    .map((g) => ({
      key: g.entity,
      label: g.label,
      options: g.hits.map((hit) => ({ kind: 'record' as const, key: `${g.entity}:${hit.id}`, hit })),
    }));
}

function needsRetry(rec: RecordView, query: string): boolean {
  if (!recordsAreCurrent(rec, query)) return false;
  return rec.status === 'error' || (rec.status === 'success' && rec.failed.length > 0);
}

/**
 * Pages first — instant and stable, so late record results never move the
 * highlighted page — then record groups (a group with an exact hit first,
 * else Vehicles → Jobs → Customers), then a Retry option when record search
 * failed. Option keys are unique across the result.
 */
export function buildOptionGroups(items: NavItem[], rec: RecordView, query: string): OptionGroup[] {
  const q = normalizeSearchQuery(query);
  const cap = q.length >= SEARCH_MIN_CHARS ? PAGES_WITH_RECORDS : MAX_RESULTS;
  const pages = filterPages(items, query).slice(0, cap);

  const groups: OptionGroup[] = [];
  if (pages.length > 0) {
    groups.push({
      key: 'pages',
      label: 'Pages',
      options: pages.map((p) => ({ kind: 'page', key: `page:${p.href}`, label: p.label, href: p.href })),
    });
  }
  groups.push(...recordGroups(rec, query));
  if (needsRetry(rec, query)) {
    groups.push({ key: 'status', label: 'Records', options: [{ kind: 'retry', key: 'retry' }] });
  }

  // Defensive de-dupe: a key must identify exactly one option.
  const seen = new Set<string>();
  return groups
    .map((g) => ({ ...g, options: g.options.filter((o) => (seen.has(o.key) ? false : (seen.add(o.key), true))) }))
    .filter((g) => g.options.length > 0);
}

/** `${listId}-${groupKey}-${index}` — the option's DOM id. */
export function optionId(listId: string, groupKey: string, index: number): string {
  return `${listId}-${groupKey}-${index}`;
}

const NOUN: Record<'pages' | SearchEntity, [string, string]> = {
  pages: ['page', 'pages'],
  vehicle: ['vehicle', 'vehicles'],
  job: ['job', 'jobs'],
  customer: ['customer', 'customers'],
};

const count = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/**
 * The polite live-region text for a settled state, or null while record
 * search for this query is still pending (the region then keeps its text).
 */
export function liveMessage(groups: OptionGroup[], rec: RecordView, query: string): string | null {
  const q = normalizeSearchQuery(query);
  if (!q) return '';
  const parts: string[] = [];
  let total = 0;
  for (const g of groups) {
    if (g.key === 'status') continue;
    total += g.options.length;
    parts.push(count(g.options.length, NOUN[g.key]));
  }

  if (q.length < SEARCH_MIN_CHARS) {
    return total === 0 ? 'No matching pages.' : `${count(total, ['result', 'results'])}: ${parts.join(', ')}.`;
  }
  if (!recordsAreCurrent(rec, query) || rec.status === 'loading' || rec.status === 'idle') return null;
  if (rec.status === 'error') return 'Record search failed. Retry is available.';

  const head = total === 0 ? 'No pages or records match.' : `${count(total, ['result', 'results'])}: ${parts.join(', ')}.`;
  return rec.failed.length > 0 ? `${head} Some records could not be searched. Retry is available.` : head;
}
