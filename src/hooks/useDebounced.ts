'use client';

import { useEffect, useState } from 'react';

/**
 * Returns `value` once it has been stable for `delay` ms. 350ms is the
 * list-page search convention (accidents, fleet tabs, replacement pool) —
 * long enough to stop a refetch per keystroke, short enough to feel live.
 */
export function useDebounced<T>(value: T, delay = 350, initial = value): T {
  const [debounced, setDebounced] = useState(initial);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(h);
  }, [value, delay]);
  return debounced;
}
