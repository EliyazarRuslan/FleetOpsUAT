'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';

/** Debounce window for auto-save — rapid edits across fields batch into one flush. */
const AUTOSAVE_DELAY_MS = 800;

/** Pending edits keyed by row id → { field: value }. */
export type StagedEdits = Record<string, Record<string, string>>;

/**
 * Module-level registry of staged-edit instances that currently hold unsaved
 * edits. Lets non-anchor navigation (e.g. in-page tab switches that UNMOUNT the
 * editing surface) check for pending edits before discarding them.
 */
const dirtyInstances = new Set<string>();

/** True when any mounted staged-edit surface has unsaved edits. */
export function hasUnsavedStagedEdits(): boolean {
  return dirtyInstances.size > 0;
}

interface UseStagedEditsParams {
  /**
   * Broad query key matched by `setQueriesData` / `invalidateQueries`
   * (e.g. ['fleet-listing']). All cached variants — every page/filter combo —
   * are updated, so staged edits stay visible regardless of the active view.
   */
  queryKey: QueryKey;
  /** PATCH one row with all of its changed fields. MUST throw on failure. */
  patchRow: (id: string, fields: Record<string, string>) => Promise<void>;
  /**
   * Apply a single field change to a cached query object and return a NEW
   * object (immutable). Receives whatever the query holds (may be undefined).
   */
  applyOptimistic: (old: unknown, id: string, field: string, value: string) => unknown;
  /** Noun used in the success toast, e.g. 'change' → "Saved 3 changes". */
  entityLabel?: string;
  /** Suppress the success toast (autosave surfaces where it becomes noise).
   *  Failure toasts always show. */
  silentSuccess?: boolean;
}

export interface StagedEditsApi {
  /** Buffer a field edit and optimistically reflect it in the cache. No network. */
  stage: (id: string, field: string, value: string) => void;
  isDirty: boolean;
  /** Total number of pending field edits across all rows. */
  count: number;
  saving: boolean;
  /** Persistent failure feedback, cleared by a successful retry or discard. */
  error: string | null;
  /** Flush all buffered edits — one PATCH per row. */
  save: () => Promise<void>;
  /** Drop all buffered edits and refetch server state. */
  discard: () => void;
}

/**
 * Auto-saving edit buffer for inline-edit table surfaces. Edits are shown
 * optimistically and flushed automatically after a short debounce
 * (AUTOSAVE_DELAY_MS) — rapid edits batch into one PATCH per row. `save()` and
 * `discard()` remain for programmatic use. Shape-agnostic — each surface
 * supplies its own `applyOptimistic` and `patchRow`.
 */
export function useStagedEdits({
  queryKey,
  patchRow,
  applyOptimistic,
  entityLabel = 'change',
  silentSuccess = false,
}: UseStagedEditsParams): StagedEditsApi {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<StagedEdits>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-save plumbing: the timer schedules the LATEST save closure (via ref)
  // so a flush never persists a stale edits snapshot.
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRef = useRef<() => Promise<void>>(async () => {});

  const stage = useCallback(
    (id: string, field: string, value: string) => {
      setEdits((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), [field]: value } }));
      queryClient.setQueriesData({ queryKey }, (old) => applyOptimistic(old, id, field, value));
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
      autosaveTimer.current = setTimeout(() => {
        autosaveTimer.current = null;
        void saveRef.current();
      }, AUTOSAVE_DELAY_MS);
    },
    [queryClient, queryKey, applyOptimistic],
  );

  const discard = useCallback(() => {
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    setEdits({});
    setError(null);
    queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const save = useCallback(async () => {
    const entries = Object.entries(edits);
    if (entries.length === 0) return;

    setSaving(true);
    setError(null);
    const savedOk = new Map<string, Record<string, string>>();
    const failed: string[] = [];
    try {
      await Promise.all(
        entries.map(async ([id, fields]) => {
          try {
            await patchRow(id, fields);
            savedOk.set(id, fields);
          } catch (err) {
            console.error('Failed to auto-save row', id, err);
            failed.push(id);
          }
        }),
      );
    } finally {
      setSaving(false);
    }

    // Remove only the (field, value) pairs we actually persisted. Edits that were
    // re-staged mid-flight (value changed) or added to other rows are preserved,
    // so a slow save can't silently swallow newer edits.
    setEdits((prev) => {
      const next: StagedEdits = {};
      for (const [id, fields] of Object.entries(prev)) {
        const saved = savedOk.get(id);
        if (!saved) {
          next[id] = fields;
          continue;
        }
        const remaining: Record<string, string> = {};
        for (const [field, value] of Object.entries(fields)) {
          if (!(field in saved) || saved[field] !== value) remaining[field] = value;
        }
        if (Object.keys(remaining).length > 0) next[id] = remaining;
      }
      return next;
    });

    if (failed.length === 0) {
      if (!silentSuccess) {
        const n = entries.reduce((acc, [, fields]) => acc + Object.keys(fields).length, 0);
        toast.success(`Saved ${n} ${entityLabel}${n === 1 ? '' : 's'}`);
      }
      queryClient.invalidateQueries({ queryKey });
    } else {
      // Don't invalidate — that would refetch server state and wipe the
      // still-pending optimistic edits for the failed rows.
      const message = `Could not save ${failed.length} row${failed.length === 1 ? '' : 's'}. Your changes are still pending.`;
      setError(message);
      toast.error(message);
    }
  }, [edits, patchRow, queryClient, queryKey, entityLabel, silentSuccess]);

  // Keep the ref pointing at the newest save closure (fresh `edits` snapshot).
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  // Unmount with a pending debounce → flush immediately (fire-and-forget) so
  // in-page tab switches don't drop the last keystrokes.
  useEffect(() => {
    return () => {
      if (autosaveTimer.current) {
        clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
        void saveRef.current();
      }
    };
  }, []);

  const count = useMemo(
    () => Object.values(edits).reduce((acc, fields) => acc + Object.keys(fields).length, 0),
    [edits],
  );
  const isDirty = count > 0;

  // Register dirty state so tab switches / other non-anchor nav can guard.
  const instanceId = useId();
  useEffect(() => {
    if (isDirty) dirtyInstances.add(instanceId);
    else dirtyInstances.delete(instanceId);
    return () => { dirtyInstances.delete(instanceId); };
  }, [isDirty, instanceId]);

  return { stage, isDirty, count, saving, error, save, discard };
}
