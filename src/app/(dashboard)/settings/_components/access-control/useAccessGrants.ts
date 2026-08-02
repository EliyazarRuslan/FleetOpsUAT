'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PermMatrix, PolicyMode } from './grants';

const MATRIX_KEY = ['field-permissions'];
const NAV_KEY = ['me-nav'];
/** Rapid grid toggles (grant-all, then a few corrections) collapse into one
 *  POST per role+module instead of one request per click. */
const FLUSH_MS = 300;

export interface GrantEntry {
  fieldName: string;
  canEdit: boolean;
}

interface MatrixResponse {
  success: boolean;
  data: PermMatrix;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  return (json as { error?: string }).error || fallback;
}

/** Policy mode drives every default shown on this screen. */
export function usePolicyMode(): { mode: PolicyMode; isLoading: boolean } {
  const { data, isLoading } = useQuery<{ success: boolean; mode?: PolicyMode }>({
    queryKey: NAV_KEY,
    queryFn: async () => {
      const res = await fetch('/api/me/nav');
      if (!res.ok) throw new Error('Failed to load policy mode');
      return res.json();
    },
    staleTime: 60_000,
  });
  return { mode: data?.mode ?? 'legacy', isLoading };
}

export interface AccessGrants {
  matrix: PermMatrix;
  isLoading: boolean;
  /** In-flight or queued writes — drives the "Saving…" affordance. */
  isSaving: boolean;
  error: string;
  clearError: () => void;
  /** Optimistically apply grants for one role+module and queue the POST. */
  setGrants: (role: string, module: string, entries: GrantEntry[]) => void;
  /** Legacy nav_access bridge — a per-href row, written outside the batch. */
  setNavAccess: (role: string, navHref: string, hasAccess: boolean) => void;
  /** Clone every grant of `source` onto `target` (server-side transaction). */
  copyFromRole: (source: string, target: string) => Promise<void>;
}

/**
 * The permission matrix plus every write path the Access Control screen needs.
 * Writes are optimistic against the react-query cache and debounced per
 * role+module; a failed flush surfaces the error and refetches to resync.
 */
export function useAccessGrants(): AccessGrants {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery<MatrixResponse>({
    queryKey: MATRIX_KEY,
    queryFn: async () => {
      const res = await fetch('/api/settings/field-permissions');
      if (!res.ok) throw new Error(await readError(res, 'Failed to load permissions'));
      return res.json();
    },
  });

  // Queued entries keyed `role::module`, plus the pending flush timer.
  // Lazy init — a plain useRef(new Map()) would rebuild and discard the Map
  // on every render.
  const pending = useRef<Map<string, Map<string, boolean>>>(null!);
  if (pending.current === null) pending.current = new Map();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    timer.current = null;
    const batches = [...pending.current.entries()];
    pending.current.clear();
    if (batches.length === 0) return;

    setSaving(true);
    try {
      // One POST per role::module batch — independent rows server-side, so
      // they can save concurrently.
      await Promise.all(batches.map(async ([key, entries]) => {
        const [role, module] = key.split('::');
        const res = await fetch('/api/settings/field-permissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            module,
            fields: [...entries].map(([fieldName, canEdit]) => ({ fieldName, canEdit })),
          }),
        });
        if (!res.ok) throw new Error(await readError(res, 'Failed to save permission'));
      }));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save permission');
      // The optimistic cache is now a lie — pull the real matrix back.
      queryClient.invalidateQueries({ queryKey: MATRIX_KEY });
    } finally {
      setSaving(false);
    }
  }, [queryClient]);

  const setGrants = useCallback((role: string, module: string, entries: GrantEntry[]) => {
    queryClient.setQueryData<MatrixResponse>(MATRIX_KEY, (prev) => {
      if (!prev) return prev;
      const roleGrants = prev.data[role] ?? {};
      const moduleGrants = { ...(roleGrants[module] ?? {}) };
      for (const entry of entries) moduleGrants[entry.fieldName] = entry.canEdit;
      return {
        ...prev,
        data: { ...prev.data, [role]: { ...roleGrants, [module]: moduleGrants } },
      };
    });

    const key = `${role}::${module}`;
    const buffered = pending.current.get(key) ?? new Map<string, boolean>();
    for (const entry of entries) buffered.set(entry.fieldName, entry.canEdit);
    pending.current.set(key, buffered);

    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, FLUSH_MS);
  }, [queryClient, flush]);

  const setNavAccess = useCallback((role: string, navHref: string, hasAccess: boolean) => {
    void (async () => {
      try {
        const res = await fetch('/api/settings/modules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, module: navHref, hasAccess }),
        });
        if (!res.ok) throw new Error(await readError(res, 'Failed to update sidebar access'));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update sidebar access');
      }
    })();
  }, []);

  const copyFromRole = useCallback(async (source: string, target: string) => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings/field-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: target, copyFrom: source }),
      });
      if (!res.ok) throw new Error(await readError(res, 'Failed to copy permissions'));
      setError('');
      await queryClient.invalidateQueries({ queryKey: MATRIX_KEY });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to copy permissions');
      throw err;
    } finally {
      setSaving(false);
    }
  }, [queryClient]);

  // Don't lose a queued batch when the admin navigates away mid-debounce.
  useEffect(() => () => {
    if (timer.current) {
      clearTimeout(timer.current);
      void flush();
    }
  }, [flush]);

  return {
    matrix: data?.data ?? {},
    isLoading,
    isSaving: saving,
    error,
    clearError: () => setError(''),
    setGrants,
    setNavAccess,
    copyFromRole,
  };
}
