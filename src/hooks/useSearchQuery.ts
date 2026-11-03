'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { normalisePlateQuery } from '@/lib/format/plate';

interface SearchQueryOptions {
  /** Starting text, e.g. `?q=` from the URL. */
  initial?: string;
  /** Debounce in ms (list-page convention: 300–350). */
  delay?: number;
  /** Compact + uppercase plate-looking queries (default true). */
  plate?: boolean;
  /** Called with the settled query — write it to the URL here. */
  onCommit?: (query: string) => void;
}

/**
 * Live search state for `SearchInput`: `input` is exactly what the user typed
 * (it stays visible), `query` is the trimmed / plate-normalised copy that
 * settles after `delay` ms and belongs in query keys. The timer runs from the
 * change handler, so no effect sets state.
 */
export function useSearchQuery({ initial = '', delay = 300, plate = true, onCommit }: SearchQueryOptions = {}) {
  const normalise = useCallback((text: string) => (plate ? normalisePlateQuery(text) : text.trim()), [plate]);
  const [input, setInput] = useState(initial);
  const [query, setQuery] = useState(() => normalise(initial));
  // `initial` usually tracks the URL (?q=). When it changes from outside —
  // a same-route navigation such as the top-bar search's deep link — reseed
  // in place (no remount, so a page's staged edits survive). Our own commits
  // write the settled query back, so they never trigger a reseed.
  const [seenInitial, setSeenInitial] = useState(initial);
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    if (normalise(initial) !== query) {
      setInput(initial);
      setQuery(normalise(initial));
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  }, [onCommit]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const settle = useCallback(
    (text: string) => {
      const next = normalise(text);
      setQuery(next);
      commitRef.current?.(next);
    },
    [normalise],
  );

  const onChange = useCallback(
    (text: string) => {
      setInput(text);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => settle(text), delay);
    },
    [delay, settle],
  );

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setInput('');
    settle('');
  }, [settle]);

  return { input, query, onChange, clear };
}
