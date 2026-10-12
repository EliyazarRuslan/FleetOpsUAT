'use client';

import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import type { UnmatchedLookup } from './missingFields';

/**
 * Lookups (plate, customer, company…) refuse values outside their master
 * list. When someone types text that matches nothing and moves on, the
 * `Combobox` keeps the text and reports it here, so the form's `SubmitHint`
 * can say "Pick a plate from the list" instead of a bare "Missing: Plate".
 * `Modal` provides one store per dialog (see `LookupDraftScope`).
 */
export interface LookupDraftStore {
  report: (id: string, draft: UnmatchedLookup | null) => void;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly UnmatchedLookup[];
}

const EMPTY: readonly UnmatchedLookup[] = [];

const same = (a: UnmatchedLookup | undefined, b: UnmatchedLookup | null) =>
  (a === undefined && b === null) || (a !== undefined && b !== null && a.label === b.label && a.message === b.message);

export function createLookupDraftStore(): LookupDraftStore {
  let entries: ReadonlyMap<string, UnmatchedLookup> = new Map();
  let snapshot: readonly UnmatchedLookup[] = EMPTY;
  const listeners = new Set<() => void>();
  return {
    report(id, draft) {
      if (same(entries.get(id), draft)) return;
      const next = new Map(entries);
      if (draft) next.set(id, draft);
      else next.delete(id);
      entries = next;
      snapshot = next.size ? [...next.values()] : EMPTY;
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
  };
}

export const LookupDraftContext = createContext<LookupDraftStore | null>(null);

const noopSubscribe = () => () => {};
const emptySnapshot = () => EMPTY;

/** Unmatched lookups in the surrounding dialog; empty outside a `LookupDraftScope`. */
export function useUnmatchedLookups(): readonly UnmatchedLookup[] {
  const store = useContext(LookupDraftContext);
  return useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.getSnapshot ?? emptySnapshot, emptySnapshot);
}

/** Mirror one combobox's unmatched text into the surrounding scope (cleared on unmount). */
export function useReportUnmatched(id: string, draft: UnmatchedLookup | null): void {
  const store = useContext(LookupDraftContext);
  const label = draft?.label;
  const message = draft?.message;
  useEffect(() => {
    if (!store) return;
    store.report(id, label !== undefined && message !== undefined ? { label, message } : null);
    return () => store.report(id, null);
  }, [store, id, label, message]);
}
