// Global record search — limits and wire types shared by the /api/search
// route (src/server/search) and the top-bar client (PageSearch). Lives in
// src/lib so client code never imports src/server/*.

/** Exact + prefix matching starts here; below it only page matching runs. */
export const SEARCH_MIN_CHARS = 2;
/** `%term%` contains matching starts here (it cannot seek an index). */
export const SEARCH_CONTAINS_MIN_CHARS = 3;
export const SEARCH_MAX_CHARS = 64;
export const SEARCH_DEFAULT_LIMIT = 5;
/** Per entity, so at most 24 records in one response. */
export const SEARCH_MAX_LIMIT = 8;

export const SEARCH_ENTITIES = ['vehicle', 'job', 'customer'] as const;
export type SearchEntity = (typeof SEARCH_ENTITIES)[number];

export const SEARCH_ENTITY_LABEL: Record<SearchEntity, string> = {
  vehicle: 'Vehicles',
  job: 'Jobs',
  customer: 'Customers',
};

export type SearchMatch = 'exact' | 'prefix' | 'contains';
export type SearchTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface SearchHit {
  entity: SearchEntity;
  /** Stable record key: plate / job id / customer code. */
  id: string;
  /** Plate | job ref (plate when the ref is null) | customer name. */
  primary: string;
  /** At most three short context chips, already formatted. */
  secondary: string[];
  /** Jobs only. */
  status?: { label: string; tone: SearchTone };
  /** Built server-side; relative, always starts with a single '/'. */
  href: string;
  match: SearchMatch;
}

export interface SearchGroup {
  entity: SearchEntity;
  label: string;
  hits: SearchHit[];
  truncated: boolean;
}

export interface SearchResponseData {
  q: string;
  groups: SearchGroup[];
  failed: SearchEntity[];
}

export interface SearchResponse {
  success: true;
  data: SearchResponseData;
}

/** Same whitespace/Unicode normalisation the server's zod schema applies, so
 *  the client's "settled query" compares equal to the echoed `q`. */
export function normalizeSearchQuery(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

const SAFE_ORIGIN = 'http://x';

/**
 * A relative in-app path: one leading slash, never protocol-relative, no
 * control characters (the URL parser strips tab/CR/LF, so `/\t/evil.com`
 * would otherwise become `//evil.com`), and it must resolve same-origin.
 */
export function isSafeInternalHref(href: unknown): href is string {
  if (typeof href !== 'string' || !/^\/(?![/\\])/.test(href)) return false;
  if (/[\x00-\x1F\x7F]/.test(href)) return false;
  try {
    return new URL(href, SAFE_ORIGIN).origin === SAFE_ORIGIN;
  } catch {
    return false;
  }
}
