'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';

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
}

export interface StagedEditsApi {
  /** Buffer a field edit and optimistically reflect it in the cache. No network. */
  stage: (id: string, field: string, value: string) => void;
  isDirty: boolean;
  /** Total number of pending field edits across all rows. */
  count: number;
  saving: boolean;
  /** Flush all buffered edits — one PATCH per row. */
  save: () => Promise<void>;
  /** Drop all buffered edits and refetch server state. */
  discard: () => void;
}

/**
 * Staged-edit buffer for inline-edit table surfaces. Replaces silent
 * auto-save-on-blur: edits accumulate locally (shown optimistically) and only
 * persist when `save()` runs. Shape-agnostic — each surface supplies its own
 * `applyOptimistic` and `patchRow`.
 */
export function useStagedEdits({
  queryKey,
  patchRow,
  applyOptimistic,
  entityLabel = 'change',
}: UseStagedEditsParams): StagedEditsApi {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<StagedEdits>({});
  const [saving, setSaving] = useState(false);

  const stage = useCallback(
    (id: string, field: string, value: string) => {
      setEdits((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), [field]: value } }));
      queryClient.setQueriesData({ queryKey }, (old) => applyOptimistic(old, id, field, value));
    },
    [queryClient, queryKey, applyOptimistic],
  );

  const discard = useCallback(() => {
    setEdits({});
    queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const save = useCallback(async () => {
    const entries = Object.entries(edits);
    if (entries.length === 0) return;

    setSaving(true);
    const savedOk = new Map<string, Record<string, string>>();
    const failed: string[] = [];
    await Promise.all(
      entries.map(async ([id, fields]) => {
        try {
          await patchRow(id, fields);
          savedOk.set(id, fields);
        } catch {
          failed.push(id);
        }
      }),
    );
    setSaving(false);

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
      const n = entries.reduce((acc, [, fields]) => acc + Object.keys(fields).length, 0);
      toast.success(`Saved ${n} ${entityLabel}${n === 1 ? '' : 's'}`);
      queryClient.invalidateQueries({ queryKey });
    } else {
      // Don't invalidate — that would refetch server state and wipe the
      // still-pending optimistic edits for the failed rows.
      toast.error(`Failed to save ${failed.length} row${failed.length === 1 ? '' : 's'} — still pending`);
    }
  }, [edits, patchRow, queryClient, queryKey, entityLabel]);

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

  return { stage, isDirty, count, saving, save, discard };
}
