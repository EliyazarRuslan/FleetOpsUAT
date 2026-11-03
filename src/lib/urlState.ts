/**
 * Pure helpers behind `useUrlState`: merge a patch into a query string and
 * parse typed values back out. A key whose value is empty, null, false or the
 * declared default is removed, so URLs only carry what differs from the
 * page's default view.
 */

export type UrlValue = string | number | boolean | null | undefined;
export type UrlPatch = Record<string, UrlValue>;

function serialise(value: UrlValue): string {
  if (value === true) return '1';
  if (value === false || value == null) return '';
  return String(value);
}

/** Returns the merged query string without a leading "?". */
export function mergeSearch(current: string, patch: UrlPatch, defaults: Record<string, string> = {}): string {
  const next = new URLSearchParams(current.startsWith('?') ? current.slice(1) : current);
  for (const [key, value] of Object.entries(patch)) {
    const text = serialise(value);
    if (text === '' || text === defaults[key]) next.delete(key);
    else next.set(key, text);
  }
  return next.toString();
}

/** One of `allowed`, else the fallback. */
export function parseEnum<T extends string>(raw: string | null | undefined, allowed: readonly T[], fallback: T): T {
  return raw != null && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

/** 1-based page number; anything invalid reads as page 1. */
export function parsePage(raw: string | null | undefined): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}
