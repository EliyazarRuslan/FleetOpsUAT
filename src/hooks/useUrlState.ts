'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { mergeSearch, parseEnum, parsePage, type UrlPatch } from '@/lib/urlState';

/**
 * Page state that belongs in the address bar (tab, section, filters, page,
 * selected record) so a view can be refreshed, bookmarked and shared.
 *
 * Reads come from `useSearchParams` during render; writes merge a patch into
 * the current query with `router.replace` (no history spam, no scroll jump,
 * no client redirect). Empty / false / default values are removed.
 *
 * The calling route must sit under a `<Suspense>` boundary — Next requires one
 * around `useSearchParams` for prerendered pages.
 */
export function useUrlState() {
  const params = useSearchParams();
  const pathname = usePathname();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();

  const setParams = useCallback(
    (patch: UrlPatch, defaults?: Record<string, string>) => {
      // Merge against the live URL, not the render-time snapshot, so two
      // writes in one event don't drop each other.
      const query = mergeSearch(window.location.search, patch, defaults);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [router, pathname],
  );

  /** Replace the whole query (e.g. switching Settings section drops the old pane's filters). */
  const resetParams = useCallback(
    (next: UrlPatch, defaults?: Record<string, string>) => {
      const query = mergeSearch('', next, defaults);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [router, pathname],
  );

  return { params, setParams, resetParams };
}

interface EnumOptions {
  /** Also clear `?page=` when the value changes (tabs and filters do). */
  resetPage?: boolean;
}

/** A closed set of values (tab / section ids) in `?key=`; the fallback is omitted from the URL. */
export function useUrlEnum<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
  { resetPage = false }: EnumOptions = {},
): [T, (next: T) => void] {
  const { params, setParams } = useUrlState();
  const value = parseEnum(params.get(key), allowed, fallback);
  const setValue = useCallback(
    (next: T) => setParams({ [key]: next, ...(resetPage ? { page: null } : {}) }, { [key]: fallback }),
    [setParams, key, fallback, resetPage],
  );
  return [value, setValue];
}

/** Free text (search, filter values, a selected record id) in `?key=`. */
export function useUrlString(key: string, { resetPage = false }: EnumOptions = {}): [string, (next: string | null) => void] {
  const { params, setParams } = useUrlState();
  const value = params.get(key) ?? '';
  const setValue = useCallback(
    (next: string | null) => setParams({ [key]: next, ...(resetPage ? { page: null } : {}) }),
    [setParams, key, resetPage],
  );
  return [value, setValue];
}

/** 1-based `?page=`; page 1 is written as no param. */
export function usePageParam(key = 'page'): [number, (page: number) => void] {
  const { params, setParams } = useUrlState();
  const page = parsePage(params.get(key));
  const setPage = useCallback((next: number) => setParams({ [key]: next }, { [key]: '1' }), [setParams, key]);
  return [page, setPage];
}
