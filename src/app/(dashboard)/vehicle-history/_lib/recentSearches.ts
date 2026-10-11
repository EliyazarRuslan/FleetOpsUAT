/**
 * Recent plate searches — a per-browser convenience list kept in
 * localStorage. Storage can be missing or throw (private mode, blocked site
 * data), so every access is guarded and the list simply reads as empty.
 */

export const RECENT_SEARCHES_KEY = 'fleetops.vehicle-history.recent';
export const RECENT_SEARCHES_LIMIT = 6;

const EMPTY: readonly string[] = Object.freeze([]);
const listeners = new Set<() => void>();

/** Parse the stored JSON into a clean, de-duplicated plate list. */
export function parseRecent(raw: string | null): readonly string[] {
  if (!raw) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY;
    const plates = parsed
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean);
    return [...new Set(plates)].slice(0, RECENT_SEARCHES_LIMIT);
  } catch {
    return EMPTY;
  }
}

/** Newest first, no duplicates, capped — returns a new list. */
export function pushRecent(list: readonly string[], plate: string): readonly string[] {
  const next = plate.trim().toUpperCase();
  if (!next) return list;
  return [next, ...list.filter((value) => value !== next)].slice(0, RECENT_SEARCHES_LIMIT);
}

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(RECENT_SEARCHES_KEY);
  } catch {
    return null;
  }
}

// useSyncExternalStore needs a stable snapshot: re-parse only when the raw
// stored string changes.
let cachedRaw: string | null = null;
let cachedList: readonly string[] = EMPTY;

export function getRecentSnapshot(): readonly string[] {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedList = parseRecent(raw);
  }
  return cachedList;
}

export function getRecentServerSnapshot(): readonly string[] {
  return EMPTY;
}

export function subscribeRecent(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Record a searched plate and notify subscribers. Storage failures are non-fatal. */
export function rememberRecent(plate: string): void {
  const next = pushRecent(getRecentSnapshot(), plate);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch (error) {
    console.error('[vehicle-history] could not save recent searches', error);
  }
  listeners.forEach((listener) => listener());
}
