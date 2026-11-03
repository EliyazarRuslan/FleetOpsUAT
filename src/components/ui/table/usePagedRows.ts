'use client';

import { useState } from 'react';
import { DEFAULT_PAGE_SIZE, paginate } from './columns';

/**
 * Client-side paging for lists longer than one page. `resetKey` (e.g. the
 * search text + filters) sends the user back to page 1 when the result set
 * changes.
 */
export function usePagedRows<T>(items: T[], resetKey: string, pageSize = DEFAULT_PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setPage(1);
  }
  const slice = paginate(items, page, pageSize);
  return { ...slice, setPage, pageSize, total: items.length };
}
