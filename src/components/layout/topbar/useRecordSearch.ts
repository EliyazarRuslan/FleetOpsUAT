'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SEARCH_MIN_CHARS, normalizeSearchQuery, type SearchEntity, type SearchGroup,
} from '@/lib/search/constants';

export type RecordSearchStatus = 'idle' | 'loading' | 'success' | 'error';

export interface RecordSearchState {
  status: RecordSearchStatus;
  /** Last settled groups, for `settledQuery` only. */
  groups: SearchGroup[];
  failed: SearchEntity[];
  /** The normalised query `groups`/`failed`/an error belong to. */
  settledQuery: string;
  retry: () => void;
}

export const RECORD_SEARCH_DEBOUNCE_MS = 250;

type Settled = Omit<RecordSearchState, 'retry'>;
const IDLE: Settled = { status: 'idle', groups: [], failed: [], settledQuery: '' };

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException ? err.name === 'AbortError' : (err as { name?: string })?.name === 'AbortError';
}

/**
 * Debounced, abortable record search for the top-bar box.
 *
 * The effect depends on the normalised query and a retry nonce only — never
 * on focus or the overlay — so focusing, ⌘K and re-focusing with a retained
 * query never fetch; only typing (or Retry) does. Every response passes a
 * sequence guard after each await, so a late reply to a superseded query can
 * never overwrite a newer one even when the browser could not abort it.
 */
export function useRecordSearch(query: string): RecordSearchState {
  const normalized = normalizeSearchQuery(query);
  const [settled, setSettled] = useState<Settled>(IDLE);
  const [retryNonce, setRetryNonce] = useState(0);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- deliberate hand-rolled debounce + AbortController + sequence guard, keyed only on the typed query and a Retry nonce (focus/⌘K never fetch); useQuery would add a result cache (retyping would serve stale groups instead of refetching) and a provider dependency the tested contract doesn't have
  useEffect(() => {
    if (normalized.length < SEARCH_MIN_CHARS) return undefined;

    const timer = setTimeout(async () => {
      const seq = ++seqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      // Previous groups stay rendered (aria-busy) so nothing flickers.
      setSettled((s) => ({ ...s, status: 'loading' }));
      const fail = (detail: unknown) => {
        console.error('[record-search]', detail);
        setSettled({ status: 'error', groups: [], failed: [], settledQuery: normalized });
      };
      try {
        const res = await fetch(`/api/search?${new URLSearchParams({ q: normalized })}`, {
          signal: controller.signal,
          credentials: 'same-origin',
        });
        if (seq !== seqRef.current) return;
        if (!res.ok) return fail(res.status);
        const body = await res.json();
        if (seq !== seqRef.current) return;
        if (!body?.success || !Array.isArray(body.data?.groups)) return fail('malformed response');
        setSettled({
          status: 'success',
          groups: body.data.groups,
          failed: Array.isArray(body.data.failed) ? body.data.failed : [],
          settledQuery: normalized,
        });
      } catch (err) {
        if (isAbortError(err) || seq !== seqRef.current) return;
        fail(err);
      }
    }, RECORD_SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      seqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [normalized, retryNonce]);

  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);

  // Below the minimum nothing is searched and the last results are dropped,
  // so retyping a query never flashes stale groups. Adjusted during render
  // (not in the effect) like useDateDeepLink.
  const below = normalized.length < SEARCH_MIN_CHARS;
  if (below && settled !== IDLE) setSettled(IDLE);
  return useMemo(
    () => (below ? { ...IDLE, retry } : { ...settled, retry }),
    [below, settled, retry],
  );
}
