'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

/**
 * Per-user ordering of Replacement Pool category bands, persisted via
 * /api/user-preferences (key `pool-category-order`). Each login arranges the
 * bands to taste; categories without a saved position fall to the end in their
 * default (managed) order. Local reorders apply instantly; saves are debounced.
 */
export function usePoolCategoryOrder(scope: string = 'pool') {
  const KEY = `category-order:${scope}`;
  const [order, setOrder] = useState<string[]>([]);
  const hydrated = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data } = useQuery<{ success: boolean; data: { value: unknown } }>({
    queryKey: ['user-preferences', KEY],
    queryFn: async () => {
      const res = await fetch(`/api/user-preferences?key=${KEY}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (hydrated.current || !data) return;
    hydrated.current = true;
    const value = data.data?.value;
    if (Array.isArray(value)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot hydration from the fetched preference; guarded by hydrated ref
      setOrder(value.filter((v): v is string => typeof v === 'string'));
    }
  }, [data]);

  const persist = useCallback((next: string[]) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      fetch('/api/user-preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: KEY, value: next }),
      }).catch((e) => console.error('[usePoolCategoryOrder] save failed:', e));
    }, 400);
  }, [KEY]);

  /** Sort the given category names by the saved order; unseen names keep input order at the end. */
  const applyOrder = useCallback(
    (names: string[]): string[] => {
      const rank = new Map(order.map((n, i) => [n, i]));
      return [...names].sort((a, b) => {
        const ra = rank.has(a) ? rank.get(a)! : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(b) ? rank.get(b)! : Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
    },
    [order],
  );

  /** Move `name` one slot up/down within the current visible ordering. */
  const move = useCallback(
    (visibleNames: string[], name: string, dir: -1 | 1) => {
      const arr = [...visibleNames];
      const i = arr.indexOf(name);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      setOrder(arr);
      persist(arr);
    },
    [persist],
  );

  return { applyOrder, move };
}
