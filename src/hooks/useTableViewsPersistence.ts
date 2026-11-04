'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { ParsedDoc } from '@/lib/tableViews/schema';
import {
  NEWER_VERSION_MESSAGE, mutateTableViews, opSetActive, tableViewsQueryKey,
  type DocOp,
} from '@/lib/tableViews/store';

const POINTER_DEBOUNCE_MS = 600;

interface PersistenceArgs {
  tableId: string;
  userId: number | null;
  /** Doc loaded, permissions known, not a newer-version (read-only) doc. */
  canWrite: boolean;
  /** The doc was written by a newer app version; writes are refused. */
  readonly: boolean;
}

export interface TableViewsPersistence {
  saving: boolean;
  error: string | null;
  setError: (message: string | null) => void;
  /** Applies `op` through the per-(user, table) write queue; resolves false on failure (already toasted). */
  run: (op: DocOp) => Promise<boolean>;
  /** Debounced write of the active-view pointer. */
  persistPointer: (id: string | null) => void;
}

/**
 * Writes for useTableViews: explicit saves (`run`) and the debounced
 * active-view pointer. A pending pointer never lands after a later save —
 * the save cancels it and carries it inside its own write.
 */
export function useTableViewsPersistence({ tableId, userId, canWrite, readonly }: PersistenceArgs): TableViewsPersistence {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pointerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPointer = useRef<string | null | undefined>(undefined);

  useEffect(() => () => { if (pointerTimer.current) clearTimeout(pointerTimer.current); }, []);

  /** Cancels the debounced pointer write; returns its target (undefined = none pending). */
  function takePendingPointer(): string | null | undefined {
    if (pointerTimer.current) clearTimeout(pointerTimer.current);
    pointerTimer.current = null;
    const pending = pendingPointer.current;
    pendingPointer.current = undefined;
    return pending;
  }

  // Goes through the same per-(user, table) write queue as explicit saves.
  function persistPointer(id: string | null) {
    if (!canWrite || userId === null) return;
    takePendingPointer();
    const uid = userId;
    pendingPointer.current = id;
    pointerTimer.current = setTimeout(() => {
      pointerTimer.current = null;
      pendingPointer.current = undefined;
      const current = qc.getQueryData<ParsedDoc>(tableViewsQueryKey(uid, tableId));
      if (current?.kind === 'ok' && current.doc.activeViewId === id) return;
      mutateTableViews(qc, uid, tableId, opSetActive(id))
        .catch((err) => console.error('[useTableViews] remembering the active view failed:', err));
    }, POINTER_DEBOUNCE_MS);
  }

  async function run(op: DocOp): Promise<boolean> {
    if (!canWrite || userId === null) {
      const message = readonly ? NEWER_VERSION_MESSAGE : 'Saved views are not available right now.';
      setError(message);
      toast.error(message);
      return false;
    }
    // A pending debounced pointer write must not land after this one: cancel
    // it and apply its pointer first inside this write (the op may then set
    // its own, e.g. Save as new view makes the new view active).
    const pending = takePendingPointer();
    const write: DocOp = pending === undefined ? op : (doc) => op(opSetActive(pending)(doc));
    setSaving(true);
    setError(null);
    try {
      await mutateTableViews(qc, userId, tableId, write);
      return true;
    } catch (err) {
      console.error('[useTableViews] save failed:', err);
      // The failed write carried the pending pointer: schedule it again.
      if (pending !== undefined) persistPointer(pending);
      const message = err instanceof Error ? err.message : 'Saving views failed.';
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { saving, error, setError, run, persistPointer };
}
