'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

/**
 * Per-user collapsed-groups state for a grouped table, persisted via
 * /api/user-preferences so every login keeps their own collapse/expand
 * layout across devices and sessions.
 *
 * Stored value: string[] of collapsed group names. Groups not in the list
 * (including ones that appear later) default to expanded. Saves are
 * debounced; local state updates instantly.
 */
export function useCollapsedGroups(prefKey: string) {
  const key = `collapsed-groups:${prefKey}`;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const hydrated = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data } = useQuery<{ success: boolean; data: { value: unknown } }>({
    queryKey: ['user-preferences', key],
    queryFn: async () => {
      const res = await fetch(`/api/user-preferences?key=${encodeURIComponent(key)}`);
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

  // Hydrate once from the server value; user interactions after that win.
  useEffect(() => {
    if (hydrated.current || !data) return;
    hydrated.current = true;
    const value = data.data?.value;
    if (Array.isArray(value)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot hydration from the fetched preference; guarded by hydrated ref
      setCollapsed(new Set(value.filter((v): v is string => typeof v === 'string')));
    }
  }, [data]);

  const persist = useCallback(
    (next: ReadonlySet<string>) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        fetch('/api/user-preferences', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, value: [...next] }),
        }).catch((e) => console.error('[useCollapsedGroups] save failed:', e));
      }, 400);
    },
    [key],
  );

  const toggle = useCallback(
    (name: string) => {
      const next = new Set(collapsed);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      setCollapsed(next);
      // Persist outside the state updater — React may replay the updater.
      persist(next);
    },
    [collapsed, persist],
  );

  const collapseAll = useCallback(
    (allNames: string[]) => {
      const next = new Set(allNames);
      setCollapsed(next);
      persist(next);
    },
    [persist],
  );

  const expandAll = useCallback(() => {
    const next = new Set<string>();
    setCollapsed(next);
    persist(next);
  }, [persist]);

  return { collapsed, toggle, collapseAll, expandAll };
}

/** Right-aligned "Collapse all / Expand all" toggle for grouped tables. */
export interface CollapseAllState {
  allCollapsed: boolean;
  onCollapseAll: () => void;
  onExpandAll: () => void;
}
