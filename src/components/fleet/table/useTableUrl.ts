'use client';

import { useCallback } from 'react';
import { usePageParam, useUrlState } from '@/hooks/useUrlState';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import { nextSort, parseSort } from './dataTableModel';

/**
 * A fleet table's view state in the address bar: `?q=` (search), `?sort=` /
 * `?dir=`, `?page=` and any filter keys. Every change but paging resets to
 * page 1. Switching Fleet tabs replaces the query, so each tab starts clean.
 */
export function useTableUrl(sortKeys?: readonly string[]) {
  const { params, setParams } = useUrlState();
  const [page, setPage] = usePageParam();
  const sort = parseSort(params.get('sort'), params.get('dir'), sortKeys);
  const search = useSearchQuery({
    initial: params.get('q') ?? '',
    delay: 350,
    onCommit: (q) => setParams({ q: q || null, page: null }),
  });
  const onSort = useCallback(
    (key: string) => {
      const next = nextSort(sort, key);
      setParams({ sort: next.key, dir: next.dir === 'desc' ? 'desc' : null, page: null });
    },
    [sort, setParams],
  );
  const setFilter = useCallback(
    (key: string, value: string | boolean | null) => setParams({ [key]: value === '' ? null : value, page: null }),
    [setParams],
  );
  /** Several filters at once (e.g. "Clear filters"); page resets. */
  const setFilters = useCallback(
    (patch: Record<string, string | null>) => setParams({ ...patch, page: null }),
    [setParams],
  );
  return { params, page, setPage, sort, onSort, search, setFilter, setFilters };
}
